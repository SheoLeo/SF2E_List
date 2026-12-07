const MODULE_ID = "sf2e-character-sheet";

const ABILITY_LABELS = {
  str: "СИЛ",
  dex: "ЛВК",
  con: "ТЕЛ",
  int: "ИНТ",
  wis: "МДР",
  cha: "ХАР"
};

const SAVE_LABELS = {
  fortitude: "Стойкость",
  reflex: "Рефлекс",
  will: "Воля"
};

const SKILL_LABELS = {
  computers: "Компьютеры",
  piloting: "Пилотирование"
};

const TRADITION_LABELS = {
  arcane: "Аркана",
  divine: "Сакральная",
  occult: "Оккультная",
  primal: "Природная"
};

const INVENTORY_TYPES = new Set([
  "weapon",
  "armor",
  "shield",
  "equipment",
  "consumable",
  "backpack",
  "treasure",
  "ammo"
]);

function formatSigned(value) {
  const num = Number(value ?? 0);
  return num >= 0 ? `+${num}` : `${num}`;
}

function getActionGlyph(item) {
  const type = item.system?.actionType?.value;
  const count = Number(item.system?.actions?.value ?? 0);
  if (type === "reaction") return "↺";
  if (type === "free") return "◇";
  if (type === "action") {
    if (count === 1) return "◆";
    if (count === 2) return "◆◆";
    if (count === 3) return "◆◆◆";
  }
  return "";
}

function getSpellTimeGlyph(spell) {
  const val = String(spell.system?.time?.value ?? "").trim().toLowerCase();
  if (val === "1") return "◆";
  if (val === "2") return "◆◆";
  if (val === "3") return "◆◆◆";
  if (val === "reaction") return "↺";
  if (val === "free") return "◇";
  return val || "";
}

Hooks.once("setup", () => {
  const { HandlebarsApplicationMixin } = foundry.applications.api;
  const { ActorSheetV2 } = foundry.applications.sheets;

  class SF2eNPCSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    _activeTab = "main";

    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-npc-sheet"],
      position: {
        width: 920,
        height: 740
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        switchTab: SF2eNPCSheet._onSwitchTab,
        editImage: SF2eNPCSheet._onEditImage,
        setAdjustment: SF2eNPCSheet._onSetAdjustment,
        rollPerception: SF2eNPCSheet._onRollPerception,
        rollSave: SF2eNPCSheet._onRollSave,
        rollSkill: SF2eNPCSheet._onRollSkill,
        rollStrike: SF2eNPCSheet._onRollStrike,
        rollDamage: SF2eNPCSheet._onRollDamage,
        openItem: SF2eNPCSheet._onOpenItem,
        postItem: SF2eNPCSheet._onPostItem,
        deleteItem: SF2eNPCSheet._onDeleteItem,
        adjustCondition: SF2eNPCSheet._onAdjustCondition,
        rollSpellAttack: SF2eNPCSheet._onRollSpellAttack,
        castSpell: SF2eNPCSheet._onCastSpell,
        adjustSlot: SF2eNPCSheet._onAdjustSlot
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/npc-sheet.hbs`,
        scrollable: [".sf-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;
      const attrs = actor.system.attributes ?? {};

      const hpVal = Number(attrs.hp?.value ?? 0);
      const hpMax = Math.max(1, Number(attrs.hp?.max ?? 1));
      const hpTemp = Number(attrs.hp?.temp ?? 0);
      const hpPercent = Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100)));

      const adjustment = attrs.adjustment ?? null;
      const traits = (actor.system.traits?.value ?? []).map((t) =>
        game.i18n.localize(CONFIG.PF2E?.creatureTraits?.[t] ?? t)
      );

      const abilities = Object.entries(ABILITY_LABELS).map(([key, label]) => ({
        key,
        label,
        mod: formatSigned(actor.system.abilities?.[key]?.mod ?? 0)
      }));

      const saves = Object.entries(SAVE_LABELS).map(([slug, fallbackLabel]) => {
        const stat = actor.saves?.[slug];
        return {
          slug,
          label: stat?.label ? game.i18n.localize(stat.label) : fallbackLabel,
          mod: formatSigned(stat?.mod ?? 0)
        };
      });

      const skills = Object.values(actor.skills ?? {})
        .filter((s) => s && (Number(s.mod ?? 0) !== 0 || s.proficient))
        .map((skill) => ({
          slug: skill.slug,
          label: SKILL_LABELS[skill.slug] ?? game.i18n.localize(skill.label ?? skill.slug),
          mod: formatSigned(skill.mod ?? 0)
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "ru"));

      const strikes = (actor.system.actions ?? [])
        .map((action, index) => ({ action, index }))
        .filter(({ action }) => action?.type === "strike")
        .map(({ action, index }) => ({
          index,
          label: action.label,
          img: action.item?.img ?? "icons/svg/sword.svg",
          variants: (action.variants ?? []).slice(0, 3).map((v, vIdx) => ({
            index: vIdx,
            label: v.label
          }))
        }));

      const specialAbilities = actor.items
        .filter((i) => i.type === "action" || i.type === "feat")
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          glyph: getActionGlyph(item)
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const inventory = actor.items
        .filter((item) => INVENTORY_TYPES.has(item.type) && !item.isCoinage)
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          qty: item.system.quantity ?? 1,
          bulk: item.bulk?.toString?.() ?? "—"
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const activeEffects = this._prepareEffects(actor);
      const spellEntries = await this._prepareSpellcasting(actor);
      const credits = Number(actor.getFlag(MODULE_ID, "credits") ?? 0);

      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const publicNotes = String(actor.system.details?.publicNotes ?? "");
      const privateNotes = String(actor.system.details?.privateNotes ?? "");

      return {
        ...context,
        actor,
        editable: this.isEditable,
        isGM: game.user.isGM,
        isMainTab: this._activeTab === "main",
        isSpellsTab: this._activeTab === "spells",
        isInventoryTab: this._activeTab === "inventory",
        isNotesTab: this._activeTab === "notes",
        level: actor.level ?? actor.system.details?.level?.value ?? 0,
        isWeak: adjustment === "weak",
        isNormal: !adjustment,
        isElite: adjustment === "elite",
        traits,
        hp: { value: hpVal, max: Number(attrs.hp?.max ?? 0), temp: hpTemp, percent: hpPercent },
        ac: actor.armorClass?.value ?? Number(attrs.ac?.value ?? 10),
        speed: attrs.speed?.total ?? attrs.speed?.value ?? 25,
        perception: formatSigned(actor.perception?.mod ?? 0),
        abilities,
        saves,
        skills,
        strikes,
        specialAbilities,
        inventory,
        activeEffects,
        spellEntries,
        credits,
        publicNotes,
        enrichedPublicNotes: await TextEditorImpl.enrichHTML(publicNotes, { relativeTo: actor }),
        privateNotes,
        enrichedPrivateNotes: await TextEditorImpl.enrichHTML(privateNotes, { relativeTo: actor })
      };
    }

    _prepareEffects(actor) {
      return actor.items
        .filter((item) => (item.type === "condition" || item.type === "effect") && item.active !== false)
        .map((item) => {
          const isCondition = item.type === "condition";
          const isValued = isCondition && Boolean(item.system?.value?.isValued);
          const badge = item.badge?.value ?? (isValued ? item.system?.value?.value : null);
          const duration = !isCondition ? (item.remainingDuration?.label ?? "") : "";
          const expired = !isCondition && Boolean(item.remainingDuration?.expired);

          return {
            id: item.id,
            slug: item.slug,
            name: item.name,
            img: item.img,
            isCondition,
            isValued,
            badge,
            duration,
            expired,
            locked: Boolean(item.isLocked)
          };
        })
        .sort((a, b) => Number(b.isCondition) - Number(a.isCondition) || a.name.localeCompare(b.name, "ru"));
    }

    async _prepareSpellcasting(actor) {
      const rawEntries = actor.spellcasting?.contents ?? Array.from(actor.spellcasting ?? []);
      const spellEntries = [];

      for (const entry of rawEntries) {
        if (!entry || typeof entry.getSheetData !== "function") continue;

        let sheetData;
        try {
          sheetData = await entry.getSheetData();
        } catch {
          continue;
        }

        const isSpontaneous = Boolean(entry.isSpontaneous);
        const isPrepared = Boolean(entry.isPrepared);

        const groups = (sheetData.groups ?? [])
          .map((group) => {
            const rank = Number(group.id ?? 0);
            const spells = (group.active ?? [])
              .map((slot, idx) => ({ slot, idx }))
              .filter(({ slot }) => Boolean(slot?.spell))
              .map(({ slot, idx }) => ({
                id: slot.spell.id,
                name: slot.spell.name,
                img: slot.spell.img,
                rank,
                slotId: slot.slotId ?? idx,
                expended: Boolean(slot.expended),
                glyph: getSpellTimeGlyph(slot.spell)
              }));

            const usesMax = Number(group.uses?.max ?? 0);
            const usesValue = Number(group.uses?.value ?? 0);
            const hasSlots = (isSpontaneous || isPrepared) && rank > 0 && usesMax > 0;

            return {
              rank,
              label: rank === 0 ? "Заговоры" : `${rank} круг`,
              hasSlots,
              usesValue,
              usesMax,
              spells
            };
          })
          .filter((g) => g.spells.length > 0 || g.usesMax > 0);

        spellEntries.push({
          id: entry.id,
          name: entry.name,
          tradition: TRADITION_LABELS[entry.tradition] ?? entry.tradition ?? "",
          attackMod: entry.statistic ? formatSigned(entry.statistic.mod) : null,
          dc: entry.statistic?.dc?.value ?? null,
          groups
        });
      }

      return spellEntries;
    }

    async _onRender(context, options) {
      await super._onRender(context, options);

      if (!this.element.dataset.sfDropBound) {
        this.element.dataset.sfDropBound = "1";
        this.element.addEventListener("dragover", (event) => event.preventDefault());
        this.element.addEventListener("drop", (event) => this._handleItemDrop(event));
      }
    }

    async _handleItemDrop(event) {
      event.preventDefault();
      if (!this.isEditable) return;

      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const data = TextEditorImpl.getDragEventData(event);
      if (data?.type !== "Item" || !data.uuid) return;

      const item = await fromUuid(data.uuid);
      if (!item || item.parent?.id === this.document.id) return;

      const itemData = item.toObject();
      if (itemData.type === "spell") {
        const dropEntryId = event.target?.closest?.("[data-entry-id]")?.dataset?.entryId;
        const fallbackEntryId = this.document.items.find((i) => i.type === "spellcastingEntry")?.id;
        const targetEntryId = dropEntryId ?? fallbackEntryId;
        if (targetEntryId) {
          itemData.system = itemData.system ?? {};
          itemData.system.location = { ...(itemData.system.location ?? {}), value: targetEntryId };
        }
      }

      await this.document.createEmbeddedDocuments("Item", [itemData]);
    }

    static _onSwitchTab(_event, target) {
      this._activeTab = target.dataset.tab;
      this.render();
    }

    static _onEditImage() {
      if (!this.isEditable) return;
      const FilePickerImpl = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
      new FilePickerImpl({
        type: "image",
        current: this.document.img,
        callback: (path) => this.document.update({ img: path })
      }).browse();
    }

    static async _onSetAdjustment(_event, target) {
      if (!this.isEditable) return;
      const value = target.dataset.adjustment || null;
      if (typeof this.document.applyAdjustment === "function") {
        await this.document.applyAdjustment(value);
      } else {
        await this.document.update({ "system.attributes.adjustment": value });
      }
    }

    static _onRollPerception(event) {
      this.document.perception?.roll({ event });
    }

    static _onRollSave(event, target) {
      this.document.saves?.[target.dataset.slug]?.roll({ event });
    }

    static _onRollSkill(event, target) {
      this.document.skills?.[target.dataset.slug]?.roll({ event });
    }

    static _onRollStrike(event, target) {
      const idx = Number(target.dataset.index);
      const variant = Number(target.dataset.variant ?? 0);
      this.document.system.actions?.[idx]?.variants?.[variant]?.roll({ event });
    }

    static _onRollDamage(event, target) {
      const idx = Number(target.dataset.index);
      this.document.system.actions?.[idx]?.damage?.({ event });
    }

    static _onOpenItem(_event, target) {
      this.document.items.get(target.dataset.itemId)?.sheet?.render(true);
    }

    static async _onPostItem(event, target) {
      const item = this.document.items.get(target.dataset.itemId);
      if (!item) return;
      if (typeof item.toMessage === "function") {
        await item.toMessage(event);
      } else {
        item.sheet?.render(true);
      }
    }

    static async _onDeleteItem(_event, target) {
      if (!this.isEditable) return;
      const item = this.document.items.get(target.dataset.itemId);
      if (item) await item.delete();
    }

    static async _onAdjustCondition(_event, target) {
      if (!this.isEditable) return;
      const slug = target.dataset.slug;
      const delta = Number(target.dataset.delta);
      if (!slug || Number.isNaN(delta)) return;
      if (delta > 0) await this.document.increaseCondition(slug);
      else await this.document.decreaseCondition(slug);
    }

    static _onRollSpellAttack(event, target) {
      const entry = this.document.spellcasting?.get(target.dataset.entryId);
      entry?.statistic?.roll({ event });
    }

    static async _onCastSpell(event, target) {
      const entry = this.document.spellcasting?.get(target.dataset.entryId);
      const spell = this.document.items.get(target.dataset.spellId);
      if (!spell) return;

      const rank = Number(target.dataset.rank);
      const slotId = target.dataset.slotId !== undefined && target.dataset.slotId !== ""
        ? Number(target.dataset.slotId)
        : undefined;

      if (entry && typeof entry.cast === "function") {
        try {
          await entry.cast(spell, { rank, slotId, message: true });
          return;
        } catch {
          // fallback ниже
        }
      }
      if (typeof spell.toMessage === "function") await spell.toMessage(event);
    }

    static async _onAdjustSlot(_event, target) {
      if (!this.isEditable) return;
      const entry = this.document.items.get(target.dataset.entryId);
      if (!entry) return;
      const rank = Number(target.dataset.rank);
      const delta = Number(target.dataset.delta);
      const slotPath = `system.slots.slot${rank}`;
      const slotData = foundry.utils.getProperty(entry, slotPath);
      if (!slotData) return;

      const max = Number(slotData.max ?? 0);
      const next = Math.max(0, Math.min(max, Number(slotData.value ?? 0) + delta));
      await entry.update({ [`${slotPath}.value`]: next });
    }
  }

  const ActorDoc = foundry.documents?.Actor ?? Actor;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eNPCSheet, {
    types: ["npc"],
    makeDefault: false,
    label: "SF2E NPC Sheet"
  });

  console.log(`${MODULE_ID} | Лист НИП SF2E зарегистрирован`);
});
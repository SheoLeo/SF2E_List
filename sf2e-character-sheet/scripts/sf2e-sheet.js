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

  class SF2eSciFiSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    _activeTab = "main";

    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet"],
      position: {
        width: 980,
        height: 780
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        switchTab: SF2eSciFiSheet._onSwitchTab,
        editImage: SF2eSciFiSheet._onEditImage,
        rollPerception: SF2eSciFiSheet._onRollPerception,
        rollSave: SF2eSciFiSheet._onRollSave,
        rollSkill: SF2eSciFiSheet._onRollSkill,
        rollStrike: SF2eSciFiSheet._onRollStrike,
        rollDamage: SF2eSciFiSheet._onRollDamage,
        adjustCredits: SF2eSciFiSheet._onAdjustCredits,
        openItem: SF2eSciFiSheet._onOpenItem,
        postItem: SF2eSciFiSheet._onPostItem,
        deleteItem: SF2eSciFiSheet._onDeleteItem,
        adjustCondition: SF2eSciFiSheet._onAdjustCondition,
        rollSpellAttack: SF2eSciFiSheet._onRollSpellAttack,
        castSpell: SF2eSciFiSheet._onCastSpell,
        adjustSlot: SF2eSciFiSheet._onAdjustSlot,
        toggleFocus: SF2eSciFiSheet._onToggleFocus,
        rollRecovery: SF2eSciFiSheet._onRollRecovery,
        toggleDying: SF2eSciFiSheet._onToggleDying,
        toggleWounded: SF2eSciFiSheet._onToggleWounded
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/sheet.hbs`,
        scrollable: [".sf-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;

      const hpVal = Number(actor.system.attributes?.hp?.value ?? 0);
      const hpMax = Math.max(1, Number(actor.system.attributes?.hp?.max ?? 1));
      const hpTemp = Number(actor.system.attributes?.hp?.temp ?? 0);
      const hpPercent = Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100)));

      const dyingVal = Number(actor.system.attributes?.dying?.value ?? 0);
      const dyingMax = Math.max(1, Number(actor.system.attributes?.dying?.max ?? 4));
      const dying = {
        value: dyingVal,
        max: dyingMax,
        isDying: dyingVal > 0,
        pips: Array.from({ length: dyingMax }, (_, i) => ({
          index: i + 1,
          filled: i < dyingVal
        }))
      };

      const woundedVal = Number(actor.system.attributes?.wounded?.value ?? 0);
      const woundedMax = Math.max(1, Number(actor.system.attributes?.wounded?.max ?? 3));
      const wounded = {
        value: woundedVal,
        max: woundedMax,
        pips: Array.from({ length: woundedMax }, (_, i) => ({
          index: i + 1,
          filled: i < woundedVal
        }))
      };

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
        .map((skill) => ({
          slug: skill.slug,
          label: SKILL_LABELS[skill.slug] ?? game.i18n.localize(skill.label ?? skill.slug),
          mod: formatSigned(skill.mod ?? 0),
          rank: Number(skill.rank ?? 0)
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

      const inventory = actor.items
        .filter((item) => INVENTORY_TYPES.has(item.type) && !item.isCoinage)
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          type: item.type,
          qty: item.system.quantity ?? 1,
          bulk: item.bulk?.toString?.() ?? "—"
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const activeEffects = this._prepareEffects(actor);
      const featGroups = this._prepareFeatsAndAbilities(actor);
      const { spellEntries, focus } = await this._prepareSpellcasting(actor);
      const bio = await this._prepareBiography(actor);
      const credits = Number(actor.getFlag(MODULE_ID, "credits") ?? 0);

      return {
        ...context,
        actor,
        editable: this.isEditable,
        isMainTab: this._activeTab === "main",
        isCombatTab: this._activeTab === "combat",
        isFeatsTab: this._activeTab === "feats",
        isSpellsTab: this._activeTab === "spells",
        isInventoryTab: this._activeTab === "inventory",
        isBioTab: this._activeTab === "biography",
        level: actor.level ?? actor.system.details?.level?.value ?? 1,
        ancestry: actor.ancestry?.name ?? "Родословная не выбрана",
        background: actor.background?.name ?? "Предыстория",
        className: actor.class?.name ?? "Класс",
        hp: { value: hpVal, max: actor.system.attributes?.hp?.max ?? 0, temp: hpTemp, percent: hpPercent },
        dying,
        wounded,
        ac: actor.armorClass?.value ?? actor.system.attributes?.ac?.value ?? 10,
        speed: actor.system.attributes?.speed?.total ?? actor.system.attributes?.speed?.value ?? 25,
        perception: formatSigned(actor.perception?.mod ?? 0),
        abilities,
        saves,
        skills,
        strikes,
        inventory,
        activeEffects,
        featGroups,
        spellEntries,
        focus,
        bio,
        credits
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

    async _prepareBiography(actor) {
      const details = actor.system.details ?? {};
      const biography = details.biography ?? {};
      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const enrich = async (text) =>
        TextEditorImpl.enrichHTML(String(text ?? ""), { relativeTo: actor });

      const appearance = String(biography.appearance ?? "");
      const backstory = String(biography.backstory ?? "");
      const campaignNotes = String(biography.campaignNotes ?? "");

      return {
        birthPlace: String(biography.birthPlace ?? ""),
        gender: String(details.gender?.value ?? ""),
        age: String(details.age?.value ?? ""),
        height: String(details.height?.value ?? ""),
        weight: String(details.weight?.value ?? ""),
        ethnicity: String(details.ethnicity?.value ?? ""),
        nationality: String(details.nationality?.value ?? ""),
        allies: String(biography.allies ?? ""),
        enemies: String(biography.enemies ?? ""),
        organizations: String(biography.organizations ?? ""),
        appearance,
        enrichedAppearance: await enrich(appearance),
        backstory,
        enrichedBackstory: await enrich(backstory),
        campaignNotes,
        enrichedCampaignNotes: await enrich(campaignNotes)
      };
    }

    _prepareFeatsAndAbilities(actor) {
      const buckets = {
        actions: { id: "actions", label: "ДЕЙСТВИЯ И СПОСОБНОСТИ", items: [] },
        class: { id: "class", label: "КЛАСС И ОСОБЕННОСТИ", items: [] },
        ancestry: { id: "ancestry", label: "РОДОСЛОВНАЯ И НАСЛЕДИЕ", items: [] },
        skill: { id: "skill", label: "ЧЕРТЫ НАВЫКОВ", items: [] },
        general: { id: "general", label: "ОБЩИЕ И ПРОЧИЕ ЧЕРТЫ", items: [] }
      };

      for (const item of actor.items) {
        if (item.type === "action") {
          buckets.actions.items.push({
            id: item.id,
            name: item.name,
            img: item.img,
            glyph: getActionGlyph(item),
            level: null
          });
          continue;
        }

        if (item.type === "feat") {
          const category = item.category ?? item.system?.category ?? "general";
          const entry = {
            id: item.id,
            name: item.name,
            img: item.img,
            glyph: getActionGlyph(item),
            level: item.level ?? item.system?.level?.value ?? null
          };

          if (category === "class" || category === "classfeature") {
            buckets.class.items.push(entry);
          } else if (category === "ancestry" || category === "ancestryfeature") {
            buckets.ancestry.items.push(entry);
          } else if (category === "skill") {
            buckets.skill.items.push(entry);
          } else {
            buckets.general.items.push(entry);
          }
        }
      }

      return Object.values(buckets)
        .map((group) => ({
          ...group,
          items: group.items.sort(
            (a, b) => Number(a.level ?? 0) - Number(b.level ?? 0) || a.name.localeCompare(b.name, "ru")
          )
        }))
        .filter((group) => group.items.length > 0);
    }

    async _prepareSpellcasting(actor) {
      const focusMax = Number(actor.system.resources?.focus?.max ?? 0);
      const focusVal = Number(actor.system.resources?.focus?.value ?? 0);
      const focus = {
        hasFocus: focusMax > 0,
        value: focusVal,
        max: focusMax,
        pips: Array.from({ length: focusMax }, (_, i) => ({
          index: i + 1,
          filled: i < focusVal
        }))
      };

      const rawEntries = actor.spellcasting?.contents ?? Array.from(actor.spellcasting ?? []);
      const spellEntries = [];

      for (const entry of rawEntries) {
        if (!entry || typeof entry.getSheetData !== "function") continue;

        let sheetData;
        try {
          sheetData = await entry.getSheetData();
        } catch (err) {
          console.warn(`${MODULE_ID} | Ошибка чтения источника заклинаний ${entry.name}:`, err);
          continue;
        }

        const isFocus = Boolean(entry.isFocusPool);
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
          isFocus,
          groups
        });
      }

      return { spellEntries, focus };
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

      if (delta > 0) {
        await this.document.increaseCondition(slug);
      } else {
        await this.document.decreaseCondition(slug);
      }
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
        } catch (err) {
          console.warn(`${MODULE_ID} | Ошибка entry.cast, выводим карточку заклинания`, err);
        }
      }

      if (typeof spell.toMessage === "function") {
        await spell.toMessage(event);
      }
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

    static async _onToggleFocus(_event, target) {
      if (!this.isEditable) return;
      const clicked = Number(target.dataset.index);
      const current = Number(this.document.system.resources?.focus?.value ?? 0);
      const next = clicked === current ? clicked - 1 : clicked;
      await this.document.update({ "system.resources.focus.value": Math.max(0, next) });
    }

    static async _onRollRecovery(event) {
      const dyingVal = Number(this.document.system.attributes?.dying?.value ?? 0);
      if (dyingVal <= 0) {
        ui.notifications.info("Персонаж не при смерти — сначала отметьте хотя бы 1 кружок «При смерти».");
        return;
      }
      if (typeof this.document.rollRecovery === "function") {
        await this.document.rollRecovery(event);
      }
    }

    static async _onToggleDying(_event, target) {
      if (!this.isEditable) return;
      const clicked = Number(target.dataset.index);
      const current = Number(this.document.system.attributes?.dying?.value ?? 0);
      const next = clicked === current ? clicked - 1 : clicked;

      if (next > current) {
        for (let i = current; i < next; i++) {
          await this.document.increaseCondition("dying");
        }
      } else if (next < current) {
        for (let i = current; i > next; i--) {
          await this.document.decreaseCondition("dying");
        }
      }
    }

    static async _onToggleWounded(_event, target) {
      if (!this.isEditable) return;
      const clicked = Number(target.dataset.index);
      const current = Number(this.document.system.attributes?.wounded?.value ?? 0);
      const next = clicked === current ? clicked - 1 : clicked;

      if (next > current) {
        for (let i = current; i < next; i++) {
          await this.document.increaseCondition("wounded");
        }
      } else if (next < current) {
        for (let i = current; i > next; i--) {
          await this.document.decreaseCondition("wounded");
        }
      }
    }

    static async _onAdjustCredits() {
      if (!this.isEditable) return;
      const current = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
      const DialogV2 = foundry.applications?.api?.DialogV2;

      const delta = await DialogV2.prompt({
        window: { title: "Корректировка кредитов" },
        content: `
          <div class="sf-dialog-body">
            <p>Текущий баланс: <strong>${current}</strong> кр.</p>
            <div class="form-group">
              <label>Изменение (+500 или -120):</label>
              <input type="text" name="delta" placeholder="+100" autofocus />
            </div>
          </div>
        `,
        ok: {
          label: "Применить",
          icon: "fa-solid fa-check",
          callback: (_ev, button) => parseInt(String(button.form?.elements?.delta?.value ?? "").trim(), 10)
        },
        rejectClose: false
      });

      if (typeof delta === "number" && !Number.isNaN(delta)) {
        await this.document.setFlag(MODULE_ID, "credits", Math.max(0, current + delta));
      }
    }
  }

  const ActorDoc = foundry.documents?.Actor ?? Actor;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eSciFiSheet, {
    types: ["character"],
    makeDefault: false,
    label: "SF2E Sci-Fi Sheet"
  });

class SF2eSciFiSheetAlt extends SF2eSciFiSheet {
    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-alt"]
    };
  }

  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eSciFiSheetAlt, {
    types: ["character"],
    makeDefault: false,
    label: "SF2E Sci-Fi sheet ALT"
  });

  console.log(`${MODULE_ID} | Автономный Sci-Fi лист зарегистрирован`);
});
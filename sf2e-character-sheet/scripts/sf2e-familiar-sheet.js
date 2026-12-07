const MODULE_ID = "sf2e-character-sheet";

const SAVE_LABELS = {
  fortitude: "Стойкость",
  reflex: "Рефлекс",
  will: "Воля"
};

const SKILL_LABELS = {
  computers: "Компьютеры",
  piloting: "Пилотирование"
};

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

Hooks.once("setup", () => {
  const { HandlebarsApplicationMixin } = foundry.applications.api;
  const { ActorSheetV2 } = foundry.applications.sheets;

  class SF2eFamiliarSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-familiar-sheet"],
      position: {
        width: 820,
        height: 660
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        editImage: SF2eFamiliarSheet._onEditImage,
        rollPerception: SF2eFamiliarSheet._onRollPerception,
        rollSave: SF2eFamiliarSheet._onRollSave,
        rollSkill: SF2eFamiliarSheet._onRollSkill,
        rollRecovery: SF2eFamiliarSheet._onRollRecovery,
        toggleDying: SF2eFamiliarSheet._onToggleDying,
        openItem: SF2eFamiliarSheet._onOpenItem,
        postItem: SF2eFamiliarSheet._onPostItem,
        deleteItem: SF2eFamiliarSheet._onDeleteItem
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/familiar-sheet.hbs`,
        scrollable: [".sf-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;
      const attrs = actor.system.attributes ?? {};

      // Список возможных владельцев (персонажи игроков)
      const masterId = actor.system.master?.id ?? "";
      const masters = game.actors
        .filter((a) => a.type === "character" && a.testUserPermission(game.user, "OWNER"))
        .map((a) => ({
          id: a.id,
          name: a.name,
          selected: a.id === masterId
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      // ОЗ и «При смерти»
      const hpVal = Number(attrs.hp?.value ?? 0);
      const hpMax = Math.max(1, Number(attrs.hp?.max ?? 1));
      const hpTemp = Number(attrs.hp?.temp ?? 0);
      const hpPercent = Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100)));

      const dyingVal = Number(attrs.dying?.value ?? 0);
      const dyingMax = Math.max(1, Number(attrs.dying?.max ?? 4));
      const dying = {
        value: dyingVal,
        max: dyingMax,
        isDying: dyingVal > 0,
        pips: Array.from({ length: dyingMax }, (_, i) => ({
          index: i + 1,
          filled: i < dyingVal
        }))
      };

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
          mod: formatSigned(skill.mod ?? 0)
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "ru"));

      const abilities = actor.items
        .filter((i) => i.type === "action" || i.type === "feat")
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          glyph: getActionGlyph(item)
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const creatureType = String(actor.system.details?.creature?.value ?? "");
      const traits = (actor.system.traits?.value ?? []).map((t) =>
        game.i18n.localize(CONFIG.PF2E?.creatureTraits?.[t] ?? t)
      );

      return {
        ...context,
        actor,
        editable: this.isEditable,
        masters,
        masterId,
        creatureType,
        traits,
        hp: { value: hpVal, max: Number(attrs.hp?.max ?? 0), temp: hpTemp, percent: hpPercent },
        dying,
        ac: actor.armorClass?.value ?? Number(attrs.ac?.value ?? 10),
        speed: attrs.speed?.total ?? attrs.speed?.value ?? 25,
        perception: formatSigned(actor.perception?.mod ?? 0),
        saves,
        skills,
        abilities
      };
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

      await this.document.createEmbeddedDocuments("Item", [item.toObject()]);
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

    static async _onRollRecovery(event) {
      const dyingVal = Number(this.document.system.attributes?.dying?.value ?? 0);
      if (dyingVal <= 0) {
        ui.notifications.info("Фамильяр не при смерти — сначала отметьте хотя бы 1 кружок «При смерти».");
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
  }

  const ActorDoc = foundry.documents?.Actor ?? Actor;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eFamiliarSheet, {
    types: ["familiar"],
    makeDefault: false,
    label: "SF2E Familiar Sheet"
  });

  console.log(`${MODULE_ID} | Лист фамильяра SF2E зарегистрирован`);
});
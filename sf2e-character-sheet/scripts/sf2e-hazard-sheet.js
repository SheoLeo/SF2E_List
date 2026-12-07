const MODULE_ID = "sf2e-character-sheet";

const SAVE_LABELS = {
  fortitude: "Стойкость",
  reflex: "Рефлекс",
  will: "Воля"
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

  class SF2eHazardSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-hazard-sheet"],
      position: {
        width: 860,
        height: 680
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        editImage: SF2eHazardSheet._onEditImage,
        rollSave: SF2eHazardSheet._onRollSave,
        openItem: SF2eHazardSheet._onOpenItem,
        postItem: SF2eHazardSheet._onPostItem,
        deleteItem: SF2eHazardSheet._onDeleteItem
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/hazard-sheet.hbs`,
        scrollable: [".sf-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;
      const attrs = actor.system.attributes ?? {};
      const details = actor.system.details ?? {};

      const hpVal = Number(attrs.hp?.value ?? 0);
      const hpMax = Math.max(0, Number(attrs.hp?.max ?? 0));
      const hpPercent = hpMax > 0 ? Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100))) : 0;

      const saves = Object.entries(SAVE_LABELS).map(([slug, fallbackLabel]) => {
        const stat = actor.saves?.[slug];
        const raw = actor.system.saves?.[slug]?.value;
        return {
          slug,
          label: stat?.label ? game.i18n.localize(stat.label) : fallbackLabel,
          mod: stat ? formatSigned(stat.mod) : (raw !== null && raw !== undefined ? formatSigned(raw) : "—"),
          rollable: Boolean(stat)
        };
      });

      const immunities = (attrs.immunities ?? []).map((i) => i.label ?? i.type ?? String(i));
      const weaknesses = (attrs.weaknesses ?? []).map((w) => w.label ?? `${w.type} ${w.value}`);
      const resistances = (attrs.resistances ?? []).map((r) => r.label ?? `${r.type} ${r.value}`);

      const traits = (actor.system.traits?.value ?? []).map((t) =>
        game.i18n.localize(CONFIG.PF2E?.hazardTraits?.[t] ?? t)
      );

      const emitsSound = String(attrs.emitsSound ?? "encounter");

      const actions = actor.items
        .filter((i) => i.type === "action" || i.type === "melee")
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          glyph: getActionGlyph(item)
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const enrich = async (text) =>
        TextEditorImpl.enrichHTML(String(text ?? ""), { relativeTo: actor });

      const description = String(details.description ?? "");
      const disable = String(details.disable ?? "");
      const routine = String(details.routine ?? "");
      const reset = String(details.reset ?? "");

      return {
        ...context,
        actor,
        editable: this.isEditable,
        level: Number(details.level?.value ?? 1),
        isComplex: Boolean(details.isComplex),
        traits,
        hp: { value: hpVal, max: hpMax, percent: hpPercent },
        ac: Number(attrs.ac?.value ?? 10),
        hardness: Number(attrs.hardness ?? 0),
        stealthDC: attrs.stealth?.dc ?? (attrs.stealth?.value !== null && attrs.stealth?.value !== undefined ? Number(attrs.stealth.value) + 10 : ""),
        stealthValue: attrs.stealth?.value ?? "",
        stealthDetails: String(attrs.stealth?.details ?? ""),
        emitsSound,
        isSoundEncounter: emitsSound === "encounter",
        isSoundTrue: emitsSound === "true",
        isSoundFalse: emitsSound === "false",
        saves,
        immunities,
        weaknesses,
        resistances,
        actions,
        description,
        enrichedDescription: await enrich(description),
        disable,
        enrichedDisable: await enrich(disable),
        routine,
        enrichedRoutine: await enrich(routine),
        reset,
        enrichedReset: await enrich(reset)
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

    static _onRollSave(event, target) {
      this.document.saves?.[target.dataset.slug]?.roll({ event });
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
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eHazardSheet, {
    types: ["hazard"],
    makeDefault: false,
    label: "SF2E Hazard Sheet"
  });

  console.log(`${MODULE_ID} | Лист опасностей SF2E зарегистрирован`);
});
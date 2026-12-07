const MODULE_ID = "sf2e-character-sheet";

const CARGO_TYPES = new Set([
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

Hooks.once("setup", () => {
  const { HandlebarsApplicationMixin } = foundry.applications.api;
  const { ActorSheetV2 } = foundry.applications.sheets;

  class SF2eVehicleSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    _activeTab = "systems";

    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-vehicle-sheet"],
      position: {
        width: 920,
        height: 720
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        switchTab: SF2eVehicleSheet._onSwitchTab,
        editImage: SF2eVehicleSheet._onEditImage,
        rollFortitude: SF2eVehicleSheet._onRollFortitude,
        openItem: SF2eVehicleSheet._onOpenItem,
        postItem: SF2eVehicleSheet._onPostItem,
        deleteItem: SF2eVehicleSheet._onDeleteItem
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/vehicle-sheet.hbs`,
        scrollable: [".sf-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;
      const attrs = actor.system.attributes ?? {};
      const details = actor.system.details ?? {};

      // Корпус (ОЗ)
      const hpVal = Number(attrs.hp?.value ?? 0);
      const hpMax = Math.max(1, Number(attrs.hp?.max ?? 1));
      const hpTemp = Number(attrs.hp?.temp ?? 0);
      const hpPercent = Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100)));
      const brokenThreshold = Number(attrs.hp?.brokenThreshold ?? Math.floor(hpMax / 2));

      // Энергощиты (хранятся во флагах модуля)
      const shieldVal = Number(actor.getFlag(MODULE_ID, "shieldsValue") ?? 0);
      const shieldMax = Number(actor.getFlag(MODULE_ID, "shieldsMax") ?? 0);
      const shieldPercent = shieldMax > 0
        ? Math.max(0, Math.min(100, Math.round((shieldVal / shieldMax) * 100)))
        : 0;

      const vehicleCategory = String(actor.getFlag(MODULE_ID, "vehicleCategory") ?? "Звездолёт");
      const powerCore = String(actor.getFlag(MODULE_ID, "powerCore") ?? "");
      const credits = Number(actor.getFlag(MODULE_ID, "credits") ?? 0);

      // Действия / бортовое вооружение
      const actions = actor.items
        .filter((i) => i.type === "action" || i.type === "melee")
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          type: item.type
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      // Грузовой отсек (без физических монет)
      const cargo = actor.items
        .filter((i) => CARGO_TYPES.has(i.type) && !i.isCoinage)
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          qty: item.system.quantity ?? 1,
          bulk: item.bulk?.toString?.() ?? "—"
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const description = String(details.description ?? "");
      const enrichedDescription = await TextEditorImpl.enrichHTML(description, { relativeTo: actor });

      const fortStat = actor.saves?.fortitude;
      const fortMod = fortStat ? formatSigned(fortStat.mod) : formatSigned(actor.system.saves?.fortitude?.value ?? 0);

      return {
        ...context,
        actor,
        editable: this.isEditable,
        isSystemsTab: this._activeTab === "systems",
        isCargoTab: this._activeTab === "cargo",
        isNotesTab: this._activeTab === "notes",
        level: Number(details.level?.value ?? 0),
        vehicleCategory,
        powerCore,
        credits,
        hp: {
          value: hpVal,
          max: Number(attrs.hp?.max ?? 0),
          temp: hpTemp,
          percent: hpPercent,
          brokenThreshold
        },
        shields: {
          value: shieldVal,
          max: shieldMax,
          percent: shieldPercent
        },
        ac: Number(attrs.ac?.value ?? 10),
        hardness: Number(attrs.hardness ?? 0),
        fortitude: fortMod,
        speed: String(details.speed ?? ""),
        pilotingCheck: String(details.pilotingCheck ?? ""),
        crew: String(details.crew ?? ""),
        passengers: String(details.passengers ?? ""),
        collisionDC: Number(details.collisionDC?.value ?? 0),
        collisionDamage: String(details.collisionDamage ?? ""),
        space: {
          long: Number(details.space?.long ?? 0),
          wide: Number(details.space?.wide ?? 0),
          high: Number(details.space?.high ?? 0)
        },
        actions,
        cargo,
        description,
        enrichedDescription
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

    static _onRollFortitude(event) {
      this.document.saves?.fortitude?.roll({ event });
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
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eVehicleSheet, {
    types: ["vehicle"],
    makeDefault: false,
    label: "SF2E Vehicle / Starship Sheet"
  });

  console.log(`${MODULE_ID} | Лист техники SF2E зарегистрирован`);
});
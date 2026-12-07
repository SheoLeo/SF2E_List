const MODULE_ID = "sf2e-character-sheet";

const LOOT_CATEGORIES = [
  { id: "weapons", label: "Оружие и щиты", types: new Set(["weapon", "shield"]) },
  { id: "armor", label: "Доспехи", types: new Set(["armor"]) },
  { id: "equipment", label: "Снаряжение", types: new Set(["equipment"]) },
  { id: "consumable", label: "Расходуемые", types: new Set(["consumable"]) },
  { id: "ammo", label: "Боеприпасы", types: new Set(["ammo"]) },
  { id: "treasure", label: "Сокровища", types: new Set(["treasure"]) },
  { id: "backpack", label: "Контейнеры", types: new Set(["backpack"]) }
];

// Перевод цены предмета PF2E в кредиты SF2E (1 зм = 10 кредитов, 1 см = 1 кредит)
function getItemCreditsValue(item) {
  const coins = item.price?.value;
  if (!coins) return 0;
  const copper = Number(coins.copperValue ?? 0);
  if (copper > 0) return Math.round((copper / 10) * 100) / 100;
  const pp = Number(coins.pp ?? 0);
  const gp = Number(coins.gp ?? 0);
  const sp = Number(coins.sp ?? 0);
  const cp = Number(coins.cp ?? 0);
  return Math.round((pp * 100 + gp * 10 + sp + cp / 10) * 100) / 100;
}

Hooks.once("setup", () => {
  const { HandlebarsApplicationMixin } = foundry.applications.api;
  const { ActorSheetV2 } = foundry.applications.sheets;

  class SF2eLootSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    _searchQuery = "";

    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-loot-sheet"],
      position: {
        width: 880,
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
        editImage: SF2eLootSheet._onEditImage,
        adjustCredits: SF2eLootSheet._onAdjustCredits,
        distributeCredits: SF2eLootSheet._onDistributeCredits,
        lootSelected: SF2eLootSheet._onLootSelected,
        openItem: SF2eLootSheet._onOpenItem,
        takeItem: SF2eLootSheet._onTakeItem,
        deleteItem: SF2eLootSheet._onDeleteItem
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/loot-sheet.hbs`,
        scrollable: [".sf-loot-main"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const actor = this.document;

      const credits = Number(actor.getFlag(MODULE_ID, "credits") ?? 0);
      const lootSheetType = actor.system.lootSheetType ?? "Loot";
      const hiddenWhenEmpty = Boolean(actor.system.hiddenWhenEmpty);

      let itemsWealth = 0;
      const categories = LOOT_CATEGORIES.map((cat) => {
        const items = actor.items
          .filter((item) => cat.types.has(item.type) && !item.isCoinage)
          .map((item) => {
            const qty = Number(item.system.quantity ?? 1);
            const unitCredits = getItemCreditsValue(item);
            const totalCredits = Math.round(unitCredits * qty * 100) / 100;
            itemsWealth += totalCredits;

            return {
              id: item.id,
              name: item.name,
              img: item.img,
              qty,
              value: totalCredits,
              bulk: item.bulk?.toString?.() ?? "—"
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name, "ru"));

        return {
          id: cat.id,
          label: cat.label,
          items
        };
      });

      const totalWealth = Math.round((credits + itemsWealth) * 100) / 100;
      const totalBulk = actor.inventory?.bulk?.value?.toString?.() ?? "—";

      return {
        ...context,
        actor,
        editable: this.isEditable,
        isGM: game.user.isGM,
        canTake: Boolean(game.user.character),
        lootSheetType,
        isLootMode: lootSheetType === "Loot",
        isMerchantMode: lootSheetType === "Merchant",
        hiddenWhenEmpty,
        credits,
        totalWealth,
        totalBulk,
        searchQuery: this._searchQuery,
        categories
      };
    }

    async _onRender(context, options) {
      await super._onRender(context, options);

      // Drag & Drop предметов из компендиумов и других листов
      if (!this.element.dataset.sfDropBound) {
        this.element.dataset.sfDropBound = "1";
        this.element.addEventListener("dragover", (event) => event.preventDefault());
        this.element.addEventListener("drop", (event) => this._handleItemDrop(event));
      }

      // Живой поиск по инвентарю
      const searchInput = this.element.querySelector(".sf-loot-search");
      if (searchInput) {
        searchInput.addEventListener("input", (event) => {
          this._searchQuery = String(event.currentTarget.value ?? "");
          this._applySearchFilter();
        });
        this._applySearchFilter();
      }
    }

    _applySearchFilter() {
      const q = this._searchQuery.trim().toLowerCase();
      const rows = this.element.querySelectorAll(".sf-loot-item-row");
      for (const row of rows) {
        const name = (row.dataset.name ?? "").toLowerCase();
        row.style.display = !q || name.includes(q) ? "" : "none";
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

    static async _onAdjustCredits() {
      if (!this.isEditable) return;
      const current = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
      const DialogV2 = foundry.applications?.api?.DialogV2;

      const delta = await DialogV2.prompt({
        window: { title: "Изменить кредиты" },
        content: `
          <div class="sf-dialog-body">
            <p>Текущий баланс: <strong>${current}</strong> кр.</p>
            <div class="form-group">
              <label>Сумма (+500 или -120):</label>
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

    static async _onDistributeCredits() {
      if (!this.isEditable) return;
      const total = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
      if (total <= 0) {
        ui.notifications.warn("В тайнике нет кредитов для распределения.");
        return;
      }

      // Собираем персонажей партии (или всех персонажей игроков)
      const partyMembers = game.actors.party?.members?.filter((a) => a.type === "character") ?? [];
      const recipients = partyMembers.length
        ? partyMembers
        : game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner);

      if (!recipients.length) {
        ui.notifications.warn("Не найдено персонажей игроков для распределения кредитов.");
        return;
      }

      const share = Math.floor(total / recipients.length);
      const remainder = total % recipients.length;
      if (share <= 0) {
        ui.notifications.warn(`Недостаточно кредитов (${total} кр.) для раздела на ${recipients.length} чел.`);
        return;
      }

      for (const pc of recipients) {
        const current = Number(pc.getFlag(MODULE_ID, "credits") ?? 0);
        await pc.setFlag(MODULE_ID, "credits", current + share);
      }

      await this.document.setFlag(MODULE_ID, "credits", remainder);
      ChatMessage.create({
        content: `<strong>${this.document.name}</strong>: распределено по <strong>${share} кр.</strong> между ${recipients.length} участниками.`
      });
    }

    static async _onLootSelected() {
      if (!game.user.isGM) return;
      const controlled = canvas.tokens?.controlled ?? [];
      const targets = controlled
        .map((t) => t.actor)
        .filter((a) => a && a.id !== this.document.id);

      if (!targets.length) {
        ui.notifications.warn("Сначала выделите токены на сцене, которые нужно обыскать.");
        return;
      }

      let collectedCredits = 0;
      const itemsToMove = [];

      for (const targetActor of targets) {
        const targetCredits = Number(targetActor.getFlag(MODULE_ID, "credits") ?? 0);
        if (targetCredits > 0) {
          collectedCredits += targetCredits;
          await targetActor.setFlag(MODULE_ID, "credits", 0);
        }

        const physical = targetActor.items.filter(
          (i) => ["weapon", "armor", "shield", "equipment", "consumable", "backpack", "treasure", "ammo"].includes(i.type) && !i.isCoinage
        );
        if (physical.length) {
          itemsToMove.push(...physical.map((i) => i.toObject()));
          await targetActor.deleteEmbeddedDocuments("Item", physical.map((i) => i.id));
        }
      }

      if (itemsToMove.length) {
        await this.document.createEmbeddedDocuments("Item", itemsToMove);
      }
      if (collectedCredits > 0) {
        const current = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
        await this.document.setFlag(MODULE_ID, "credits", current + collectedCredits);
      }

      ui.notifications.info(`Обыскано токенов: ${targets.length}. Перенесено предметов: ${itemsToMove.length}, кредитов: ${collectedCredits}.`);
    }

    static _onOpenItem(_event, target) {
      this.document.items.get(target.dataset.itemId)?.sheet?.render(true);
    }

    static async _onTakeItem(_event, target) {
      const pc = game.user.character;
      if (!pc) {
        ui.notifications.warn("К вашему профилю не привязан персонаж.");
        return;
      }
      const item = this.document.items.get(target.dataset.itemId);
      if (!item) return;

      await pc.createEmbeddedDocuments("Item", [item.toObject()]);
      await item.delete();
      ui.notifications.info(`${pc.name} забирает: ${item.name}`);
    }

    static async _onDeleteItem(_event, target) {
      if (!this.isEditable) return;
      const item = this.document.items.get(target.dataset.itemId);
      if (item) await item.delete();
    }
  }

  const ActorDoc = foundry.documents?.Actor ?? Actor;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2eLootSheet, {
    types: ["loot"],
    makeDefault: false,
    label: "SF2E Loot Sheet"
  });

  console.log(`${MODULE_ID} | Лист добычи SF2E зарегистрирован`);
});
const MODULE_ID = "sf2e-character-sheet";

const STASH_TYPES = new Set([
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

  class SF2ePartySheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    _activeTab = "overview";

    static DEFAULT_OPTIONS = {
      classes: ["sf2e-scifi-sheet", "sf2e-party-sheet"],
      position: {
        width: 940,
        height: 700
      },
      window: {
        resizable: true
      },
      form: {
        submitOnChange: true,
        closeOnSubmit: false
      },
      actions: {
        switchTab: SF2ePartySheet._onSwitchTab,
        editImage: SF2ePartySheet._onEditImage,
        openMember: SF2ePartySheet._onOpenMember,
        removeMember: SF2ePartySheet._onRemoveMember,
        adjustCredits: SF2ePartySheet._onAdjustCredits,
        distributeCredits: SF2ePartySheet._onDistributeCredits,
        openItem: SF2ePartySheet._onOpenItem,
        takeItem: SF2ePartySheet._onTakeItem,
        deleteItem: SF2ePartySheet._onDeleteItem
      }
    };

    static PARTS = {
      sheet: {
        template: `modules/${MODULE_ID}/templates/party-sheet.hbs`,
        scrollable: [".sf-party-body"]
      }
    };

    async _prepareContext(options) {
      const context = await super._prepareContext(options);
      const party = this.document;

      const rawMembers = Array.from(party.members ?? []);
      let membersCreditsTotal = 0;

      const members = rawMembers.map((m) => {
        const hpVal = Number(m.system.attributes?.hp?.value ?? 0);
        const hpMax = Math.max(1, Number(m.system.attributes?.hp?.max ?? 1));
        const hpPercent = Math.max(0, Math.min(100, Math.round((hpVal / hpMax) * 100)));
        const credits = Number(m.getFlag(MODULE_ID, "credits") ?? 0);
        membersCreditsTotal += credits;

        // Активные действия исследования персонажа
        const explorationIds = Array.isArray(m.system.exploration) ? m.system.exploration : [];
        const activities = explorationIds
          .map((id) => m.items.get(id)?.name)
          .filter(Boolean);

        return {
          id: m.id,
          name: m.name,
          img: m.img,
          level: m.level ?? m.system.details?.level?.value ?? 1,
          className: m.class?.name ?? (m.type === "character" ? "Персонаж" : m.type),
          hp: { value: hpVal, max: Number(m.system.attributes?.hp?.max ?? 0), percent: hpPercent },
          ac: m.armorClass?.value ?? Number(m.system.attributes?.ac?.value ?? 10),
          perception: formatSigned(m.perception?.mod ?? 0),
          speed: m.system.attributes?.speed?.total ?? m.system.attributes?.speed?.value ?? 25,
          fortitude: formatSigned(m.saves?.fortitude?.mod ?? 0),
          reflex: formatSigned(m.saves?.reflex?.mod ?? 0),
          will: formatSigned(m.saves?.will?.mod ?? 0),
          credits,
          activities
        };
      });

      const stashCredits = Number(party.getFlag(MODULE_ID, "credits") ?? 0);
      const stashItems = party.items
        .filter((item) => STASH_TYPES.has(item.type) && !item.isCoinage)
        .map((item) => ({
          id: item.id,
          name: item.name,
          img: item.img,
          qty: item.system.quantity ?? 1,
          bulk: item.bulk?.toString?.() ?? "—"
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ru"));

      return {
        ...context,
        actor: party,
        editable: this.isEditable,
        isGM: game.user.isGM,
        canTake: Boolean(game.user.character),
        isOverviewTab: this._activeTab === "overview",
        isExplorationTab: this._activeTab === "exploration",
        isStashTab: this._activeTab === "stash",
        members,
        memberCount: members.length,
        stashCredits,
        totalPartyCredits: stashCredits + membersCreditsTotal,
        stashItems
      };
    }

    async _onRender(context, options) {
      await super._onRender(context, options);

      if (!this.element.dataset.sfDropBound) {
        this.element.dataset.sfDropBound = "1";
        this.element.addEventListener("dragover", (event) => event.preventDefault());
        this.element.addEventListener("drop", (event) => this._handleDrop(event));
      }
    }

    async _handleDrop(event) {
      event.preventDefault();
      if (!this.isEditable) return;

      const TextEditorImpl = foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
      const data = TextEditorImpl.getDragEventData(event);
      if (!data?.uuid) return;

      // Перетаскивание актёра в состав группы
      if (data.type === "Actor") {
        const droppedActor = await fromUuid(data.uuid);
        if (!droppedActor || droppedActor.id === this.document.id) return;
        if (typeof this.document.addMembers === "function") {
          await this.document.addMembers(droppedActor);
        }
        return;
      }

      // Перетаскивание предмета в тайник группы
      if (data.type === "Item") {
        const item = await fromUuid(data.uuid);
        if (!item || item.parent?.id === this.document.id) return;
        await this.document.createEmbeddedDocuments("Item", [item.toObject()]);
      }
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

    static _onOpenMember(_event, target) {
      game.actors.get(target.dataset.memberId)?.sheet?.render(true);
    }

    static async _onRemoveMember(_event, target) {
      if (!this.isEditable) return;
      const member = game.actors.get(target.dataset.memberId);
      if (member && typeof this.document.removeMembers === "function") {
        await this.document.removeMembers(member);
      }
    }

    static async _onAdjustCredits() {
      if (!this.isEditable) return;
      const current = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
      const DialogV2 = foundry.applications?.api?.DialogV2;

      const delta = await DialogV2.prompt({
        window: { title: "Кредиты в тайнике группы" },
        content: `
          <div class="sf-dialog-body">
            <p>Текущий баланс тайника: <strong>${current}</strong> кр.</p>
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

    static async _onDistributeCredits() {
      if (!this.isEditable) return;
      const total = Number(this.document.getFlag(MODULE_ID, "credits") ?? 0);
      if (total <= 0) {
        ui.notifications.warn("В тайнике группы нет кредитов для распределения.");
        return;
      }

      const recipients = Array.from(this.document.members ?? []).filter((a) => a.type === "character");
      if (!recipients.length) {
        ui.notifications.warn("В группе нет персонажей игроков.");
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
      ui.notifications.info(`${pc.name} забирает из тайника: ${item.name}`);
    }

    static async _onDeleteItem(_event, target) {
      if (!this.isEditable) return;
      const item = this.document.items.get(target.dataset.itemId);
      if (item) await item.delete();
    }
  }

  const ActorDoc = foundry.documents?.Actor ?? Actor;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(ActorDoc, MODULE_ID, SF2ePartySheet, {
    types: ["party"],
    makeDefault: false,
    label: "SF2E Party Sheet"
  });

  console.log(`${MODULE_ID} | Лист группы SF2E зарегистрирован`);
});
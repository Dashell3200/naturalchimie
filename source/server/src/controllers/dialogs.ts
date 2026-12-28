import { say } from "@naturalchimie/common/text.ts";
import { WHEEL_PLACE } from "@naturalchimie/common/landmarks.ts";
import { dialogById } from "../models/quests/dialogData.ts";
import { HttpError } from "../core/errors.ts";
import { readFacts } from "../models/world/facts.ts";
import { followToAltus } from "../models/player/owl.ts";
import { findPlace, guideAt, OPEN_DAYS_PLACE } from "../models/world/places.ts";
import type { AsPlayer } from "./asPlayer.ts";
import { endConversation } from "../models/player/player.ts";
import { expectedDialogs, settleQuest } from "../models/quests/quests.ts";
import { object, text, type App } from "../core/routes.ts";
import { OPENING, CONTINUE, GUIDES, availableDialogs, choicesOf, enter, visitSchool, answer } from "../models/quests/dialogs.ts";

export function registerDialogs(app: App, asPlayer: AsPlayer) {

  app.post("/api/talk", { schema: { body: object({ dialog: text(30) }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { active } = await settleQuest(tx, player);
      const facts = await readFacts(tx, player);
      const available = availableDialogs(player, facts, active);
      // Those are talked to by clicking on their place, on the map.
      const guide = GUIDES.has(request.body.dialog) && dialogById.get(request.body.dialog);
      if (guide && guideAt(findPlace(guide.place!), facts) === guide.id) available.push({ dialog: guide, forQuest: false });
      // Katarina is not in the place's list: one talks to her from her wheel's page.
      if (player.place_id === WHEEL_PLACE) available.push({ dialog: dialogById.get("wheel")!, forQuest: false });
      const found = available.find(({ dialog }) => dialog.id === request.body.dialog);
      if (!found) throw new HttpError(409, say("errors.personAway"));
      const { dialog } = found;
      return answer(tx, player, await enter(tx, player, dialog, dialog.links.begin ? OPENING : "begin", active));
    }),
  );

  app.post("/api/talk/answer", { schema: { body: object({ choice: text(30) }) } }, (request) =>
    asPlayer(request, async (tx, player) => {
      const { choice } = request.body;
      const { rows: [row] } = await tx.query<{ dialog: string; phase: string }>("SELECT dialog, phase FROM conversations WHERE user_id = $1", [player.user_id]);
      const dialog = row && dialogById.get(row.dialog);
      if (!dialog) throw new HttpError(409, say("errors.conversationOver"));
      const { active } = await settleQuest(tx, player);
      if (dialog.kind === "quest" && !expectedDialogs(active, player.place_id).includes(dialog)) {
        throw new HttpError(409, say("errors.conversationOver"));
      }
      if (!choicesOf(dialog, row.phase, await readFacts(tx, player)).some((c) => c.id === choice)) throw new HttpError(409, say("errors.badAnswer"));
      const link = dialog.links[choice];
      const go = choice === CONTINUE ? dialog.phases[row.phase].go! : link?.go;
      // Once the visit is over, the open day organizer only expects those who came from the Grande Place.
      if (GUIDES.has(dialog.id) && go?.startsWith("dialog:") && player.place_id !== OPEN_DAYS_PLACE) {
        await endConversation(tx, player.user_id);
        return answer(tx, player, null);
      }
      if (go?.startsWith("dialog:")) return answer(tx, player, await enter(tx, player, dialogById.get(go.slice(7))!, "begin", active));
      if (go === "recall") {
        await followToAltus(tx, player);
        return answer(tx, player, null);
      }
      if (link && !link.to) {
        await endConversation(tx, player.user_id);
        const text = go?.startsWith("enrol:") ? await visitSchool(tx, player, go.slice(6)) : null;
        return answer(tx, player, null, text ? [{ title: say("events.openDays"), text }] : []);
      }
      return answer(tx, player, await enter(tx, player, dialog, link?.to ?? choice, active));
    }),
  );

}

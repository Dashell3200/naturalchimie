/** Start screen: the pyramid sleeps, wakes at the first gesture, and opens the board. Ported from Loader.hx. */
import { Container, Graphics, Text } from "pixi.js";
import { elastic, linear, out, Particle, quint } from "./motion.ts";
import type { Theatre } from "./objects.ts";
import { Clip, Digits } from "./swf.ts";
import { t } from "../core/i18n.tsx";

const PYRAMID = { x: 99, y: 130 };
const at = <T extends Container>(view: T, x: number, y: number) => (view.position.set(x, y), view);

export async function openCurtain(root: Container, theatre: Theatre, goldScore: number | null, press: (label: string) => Promise<void>) {
  const invite = new Text({
    text: t("game.clickToPlay"),
    style: { fontFamily: "Trebuchet MS, Verdana, sans-serif", fontWeight: "bold", fontSize: 14, fill: 0xffff00, dropShadow: { color: 0xff6600, blur: 4, distance: 0, alpha: 0.9 } },
    resolution: 4,
  });
  invite.anchor.set(0.5, 0);
  const sleeper = new Clip("goesAlive");
  const pyramid = at(new Container({ children: [at(sleeper, -2.9, 26.8)] }), PYRAMID.x, PYRAMID.y);
  const panel: Container = new Container();
  panel.addChild(new Clip("startPanel"), at(invite, 100, 161));
  const curtain: Container = new Container();
  curtain.addChild(panel, pyramid);
  root.addChild(curtain);

  await press(t("game.clickToPlay"));
  theatre.sound("click");
  void theatre.animate(20, (k) => (invite.alpha = 1 - k), out(quint));
  await theatre.animate(2.5, (k) => {
    pyramid.y = PYRAMID.y + 7 * k;
    pyramid.scale.set(1 - 0.2 * k);
  }, out(quint));
  let opening = false;
  const spring = out(elastic(1.6));
  void theatre.animate(55, (k) => {
    if (opening) return;
    pyramid.y = PYRAMID.y + 7 - 8.4 * spring(k);
    pyramid.scale.set(0.8 + 0.2 * spring(k));
  });
  sleeper.frame = 2;
  void theatre.until((t) => !sleeper.destroyed && sleeper.play(t));

  if (goldScore !== null) {
    const score = new Digits("goldDigits", "left");
    score.value = goldScore;
    score.scale.set(1.92);
    const still = new Clip("toBeat");
    const contract = at(new Container({ children: [still, at(score, 74, 13.7)] }), 209.7, 171.6);
    const band = at(new Clip("band"), -210, 166.8);
    const window = new Graphics().rect(0, 0, 200, 356).fill(0xffffff);
    const slide = new Container({ children: [band, contract, window] });
    slide.mask = window;
    band.y = 142;
    panel.addChild(slide);
    await theatre.animate(10, (k) => {
      band.x = -210 * (1 - k);
      contract.x = 209.7 * (1 - k);
    }, out(quint));
    await press(t("game.start"));
  } else await theatre.animate(23, () => {});

  theatre.sound("activation");
  opening = true;
  await theatre.animate(14, (k) => {
    pyramid.scale.set(1 - k);
    pyramid.angle = 300 * k;
  }, linear);
  pyramid.visible = false;
  const spark = new Clip("vanish");
  const p = new Particle(spark);
  [p.x, p.y, p.timer] = [pyramid.x, pyramid.y, 20];
  theatre.add(p);
  void theatre.until((t) => !spark.destroyed && spark.play(t));
  // The board appears in a growing circle.
  const hole = new Graphics();
  curtain.addChild(hole);
  curtain.setMask({ mask: hole, inverse: true });
  void theatre.animate(1 / 0.063, (k) => hole.destroyed || hole.clear().circle(pyramid.x, pyramid.y, 1 + 300 * k).fill(0xffffff), quint).then(() => {
    curtain.destroy({ children: true });
  });
}

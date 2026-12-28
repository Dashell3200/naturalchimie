/** nginx serves the pages: nothing but its configuration says what they may load. A real run is in .github/workflows/ci.yml. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const template = readFileSync("client/nginx/default.conf.template", "utf8");

it("ne laisse les pages charger que les fichiers du jeu", () => {
  const [, policy] = /Content-Security-Policy "([^"]+)"/.exec(template)!;
  expect(policy).toContain("default-src 'self'");
  expect(policy).not.toMatch(/unsafe|\*|https?:/);
});

it("ne transmet que l'adresse vérifiée du visiteur", () => {
  expect([...template.matchAll(/X-Forwarded-For (.*);/g)].map(([, value]) => value)).toEqual(["$remote_addr"]);
});

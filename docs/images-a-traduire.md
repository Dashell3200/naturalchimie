# Images contenant du texte

Relevé du 28 décembre 2026, à l'œil, sur toutes les images de `client/public`. Deux façons de les traduire : redessiner l'image dans chaque langue, ou la vider de son texte et laisser la page l'écrire. La seconde est préférable partout où le texte est sur un fond simple : une seule image, et les traductions restent dans `client/translation`.

## À traiter en premier : le joueur doit lire ce texte

| Image | Texte | Proposition |
| --- | --- | --- |
| `skin/mainMenu_bank.png`, `_cex`, `_guildian`, `_help`, `_map` | Banque, ChouettEX, Journal, Aide, Monde | vider ; le texte courbe peut s'écrire en SVG |
| `skin/game_pause.webp` | Pause, Volume, Musique, Bruitages, Reprendre | vider |
| `skin/game_quest1.webp` | Vous pouvez arrêter la partie pour continuer votre quête. Voulez-vous arrêter maintenant ? | vider |
| `skin/game_quest2.webp` | le même, avec : (Si vous continuez, attention à ne pas détruire les éléments de votre mission) | vider |
| `skin/game_done.webp` | Mission accomplie ! | remplacer par du texte |
| `game/client0.webp` | Fin de partie | vider la planche |
| `game/modes0.webp` | Aide : déplacer, tourner, poser, pause | vider la planche |
| `game/modes2.webp` | Score à battre ; coups ? | vider la planche |
| `cauldron/0.webp` | Cette recette vous rapporte : (six cartes) ; Élémentaire, Cosmétique, Inutilité publique, Vestimentaire, Combat alchimique : + 1 point ! | vider la planche |
| `cauldron/4.webp` | Résultat : ; Hélas, aucun ingrédient jeté dans le puits ne correspond à votre objectif en cours… ; Vos ingrédients ont bien été pris en compte. La guilde et le royaume vous remercient ! | vider la planche |
| `cup/graph.webp` | Lun, Mar, Mer, Jeu, Ven, Sam, Dim. Le haut garde aussi un message d'erreur de l'outil d'extraction, à effacer | vider ; `Intl` donne les jours |

## Titres décorés

Le texte fait partie du dessin : chaque langue demande sa propre image.

| Image | Texte |
| --- | --- |
| `skin/grim_menu_elem.gif`, `skin/grim_title_0.jpg` | Élémentaire |
| `skin/grim_menu_cos.gif`, `skin/grim_title_1.jpg` | Cosmétique |
| `skin/grim_menu_ip.gif`, `skin/grim_title_2.jpg` | Inutilité publique |
| `skin/grim_menu_vet.gif`, `skin/grim_title_3.jpg` | Vestimentaire |
| `skin/grim_menu_ca.gif`, `skin/grim_title_4.jpg` | Combat alchimique |
| `skin/score/pts.gif` | Pts |

## Images de l'aide

Ce sont des captures du site d'origine. Une fois l'interface traduite, il est plus simple de refaire des captures dans chaque langue que de les redessiner.

Dans `help/` : `help_01`, `04`, `08`, `11`, `14` à `22` (`17` : un bout de phrase), `25` à `28`, `30` à `36`, `39` à `42`, `44`, `47`, `48`, `50`, `51`, `56`, `68`, `69` et `71`. Les autres n'ont pas de texte, ou seulement des nombres.

## Décors, à garder tels quels

Noms propres ou plaisanteries lisibles dans le décor : `scenes/apchl.webp` (Audepint), `gmkrom.webp` (Kromlech Penkrack, Gemini), `skguic.webp` (Al & Xandra), `jzsaka.webp` (tableau de Jeezara), `jzdoor.webp` (« Jeezara, c'est là », « Visite gratuite »), `wheel/machine.webp` (ChouettEX), `shop/cpoum.png` et `smileys/poum.gif` (POUM), `elements/18.png` et `objects/destroyer18.png` (pyro), `objects/questobjk7.png` (Pyrite HF), `objects/questobjmichel.png` (Alchimichelin), `skin/race/negoc.png` (Bonus, Cool), `skin/icon_talk.png` (Bla ?), ainsi que le nom du jeu (`skin/client_game_header.png`, `header_bg.gif`, `welcome.jpg`).

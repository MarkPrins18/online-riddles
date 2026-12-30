# Zaken: kwaliteitsnorm en werkwijze

Alle officiële zaken staan als JSON in `content/cases/`. Dat is de bron; de
database wordt eruit gevuld. Pas een zaak dus hier aan, niet in Supabase.

## De norm

Een zaak mag pas gepubliceerd worden als elk antwoord "ja" is:

1. **Verrassing.** Verandert de oplossing hoe je het verhaal leest? "Het was een
   gewoonte" of "toeval" is geen oplossing.
2. **Eerlijkheid.** Wijst minstens één detail in het verhaal naar de oplossing,
   zonder haar te verklappen? Staat er niets in dat achteraf een leugen is?
3. **Noodzaak.** Past de sterkste andere verklaring duidelijk slechter?
4. **Haalbaarheid.** Kom je er met gewone kennis en 10 tot 25 ja/nee-vragen?
5. **Navertelbaarheid.** Kun je hem morgen in één zin aan een collega vertellen?
6. **Taal.** Zijn Nederlands en Engels allebei natuurlijk geschreven, met
   dezelfde feiten? (Vertaal de bedoeling, niet de woorden.)
7. **Eigen werk.** Geen bekend raadsel, geen kaart uit een bestaand spel, geen
   navertelde film. Ook geen variant daarvan met andere namen.

## Status van een zaak

| `review.status` | Betekent |
| --- | --- |
| `draft` | Geschreven, nog niet beoordeeld. Wordt nooit gepubliceerd. |
| `validated` | De automatische controle (`npm run cases:check`) is geslaagd. |
| `edited` | Ook redactioneel gelezen tegen de norm hierboven. Mag live. |
| `playtested` | Ook door minstens drie echte groepen gespeeld. |

`playtested` kan alleen met vastgelegde speeltests in de tabel
`case_playtests`; de database weigert de status anders. Zet hem nooit op gevoel.

## Bestanden

- `classic/*.json`: Klassiek (kamer) en Vertelkaart. Lijst met zaken.
- `witness/*.json`: Getuigen.
- `weekly/*.json`: Zaak van de Week, met `publishOn`.

## Klassieke zaak

```json
{
  "slug": "korte-naam-in-kleine-letters",
  "legacyTitle": "alleen bij een herschreven oude zaak: de oude Nederlandse titel",
  "theme": "Crime",
  "difficulty": "easy | medium | hard",
  "mood": "mild | dark | intense",
  "minutes": 10,
  "familyFriendly": true,
  "tags": ["death"],
  "open": true,
  "nl": {
    "title": "...",
    "scenario": "Wat iedereen hoort. 20 tot 60 woorden.",
    "solution": "Wat er echt gebeurde. 30 tot 80 woorden.",
    "facts": [
      { "kind": "core", "text": "Nodig om de zaak op te lossen" },
      { "kind": "detail", "text": "Leuk om te weten, niet nodig" }
    ],
    "hints": ["duwtje", "duidelijker", "bijna verklapt"]
  },
  "en": { "...": "zelfde vorm" },
  "review": {
    "status": "edited",
    "twist": "waardoor je het verhaal anders leest",
    "clue": "welk detail in het verhaal ernaar wijst",
    "alternative": "sterkste andere verklaring, en waarom die slechter past"
  }
}
```

- `facts`: 2 tot 4 `core`, 0 tot 3 `detail`. Kernfeiten zijn korte beweringen
  die de Verteller herkent in de woorden van een speler. Nooit een exact woord,
  naam of getal eisen dat er niet toe doet.
- `mood`: `mild` = geen dood, geweld of zwaar leed; `dark` = dood, misdaad of
  verdriet, zonder details; `intense` = angstaanjagend of schokkend.
- `familyFriendly`: alleen `true` als je hem zonder aarzelen aan een kind van
  acht vertelt. `mild` is daarvoor niet genoeg.
- `tags` (gevoelige inhoud): `death`, `grief`, `illness`, `violence`, `crime`,
  `accident`, `addiction`, `animal-harm`, `fear`.
- `open`: heeft een eigen openbare pagina (Vertelkaart). Laat ongeveer de helft
  op `false`, zodat kamers verse zaken houden.

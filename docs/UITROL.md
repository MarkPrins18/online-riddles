# De nieuwe versie live zetten, en weer terug

Reken op een halfuur, waarvan een paar seconden aan de database. Doe het op een
rustig moment: overdag doordeweeks, niet op zaterdagavond.

**Volgorde is belangrijk: eerst de database, dan de app.** De oude app werkt op
de nieuwe database. De nieuwe app werkt niet op de oude database. En let op:
zodra je de pull request samenvoegt met `main`, zet Vercel de nieuwe versie
meteen live.

## Voorbereiding (kan dagen van tevoren)

1. **Inlogmails.** Volg [`SUPABASE_ACCOUNT_SETUP.md`](../SUPABASE_ACCOUNT_SETUP.md):
   eigen mailserver (SMTP) en de code in twee sjablonen. Zonder deze stap kan
   niemand inloggen, jij als beheerder ook niet.
2. **Limieten in Supabase.** Kijk bij Authentication > Rate Limits naar
   "anonymous sign-ins". Standaard is dat 30 per uur per internetverbinding.
   Een feestje, klas of café zit op één verbinding, dus zet hem op 300.
3. **Aantal live verbindingen.** Iedere speler houdt er één open. Het gratis
   abonnement stopt bij 200 tegelijk, Pro begint bij 500. Daarboven speelt
   iemand door met een vertraging van een paar seconden.
4. **Vercel.** Controleer bij Settings > Environment Variables dat
   `NEXT_PUBLIC_SUPABASE_URL` en `NEXT_PUBLIC_SUPABASE_ANON_KEY` bij het goede
   project horen. `NEXT_PUBLIC_GA4_MEASUREMENT_ID` alleen invullen als je
   Google Analytics wilt; leeg betekent geen keuzemelding en geen verzoeken
   naar Google.

## Uitrol

Alles hieronder gebeurt in Supabase, in de SQL Editor, tenzij er iets anders
staat. Plak steeds de hele inhoud van het bestand en druk op Run.

| Stap | Wat | Goed als |
| --- | --- | --- |
| 1 | **Back-up.** Pro: Database > Backups, kijk of er een van vandaag is. Gratis: `supabase db dump` (zie onderaan). | je hebt een bestand of een back-up van vandaag |
| 2 | `supabase/checks/voor-uitrol.sql` | nergens STOP; bewaar de uitkomst |
| 3 | `supabase/migrations/20261230120000_product_evolution.sql` | "Success" |
| 4 | `supabase/migrations/20261231120000_admin_and_accounts.sql` | "Success" |
| 5 | `supabase/content/cases.sql` | "Success" |
| 6 | `supabase/checks/na-uitrol.sql` | nergens STOP, en de aantallen van spelers zijn niet gedaald |
| 7 | Open de **oude, live** site en speel één zaak met twee telefoons | werkt zoals altijd |
| 8 | Open de **voorbeeldversie** (de Vercel-link in de pull request) en loop de lijst hieronder na | alles werkt |
| 9 | Voeg de pull request samen | Vercel meldt "Production: Ready" |
| 10 | Loop de lijst nog één keer na op de echte site | klaar |

Elke migratie is één geheel: gaat er iets mis, dan verandert er niets. Meldt
hij "lock timeout", dan was er iemand druk bezig; druk gewoon nog eens op Run.
Alles mag vaker dan één keer.

De voorbeeldversie werkt pas na stap 5, en alleen als Vercel daar dezelfde
Supabase-gegevens gebruikt als voor de echte site. Gebruikt hij die, dan zijn
testkamers daar dus ook echt; ze verdwijnen na 24 uur vanzelf.

**Nalopen (10 minuten, twee telefoons):**

- [ ] Kamer maken, meedoen via de link, een zaak spelen tot en met de onthulling
- [ ] Een tweede zaak starten: het is een andere
- [ ] Eén zaak in de modus Getuigen beginnen (minimaal 3 spelers)
- [ ] De weekzaak openen en vier vragen stellen
- [ ] Inloggen met een e-mailadres dat nog nooit is gebruikt: er komt een code
- [ ] Een zaak melden, en de melding terugzien in `/admin`

## Jezelf beheerder maken

Log eerst één keer in op de site met je e-mailadres. Daarna, in de SQL Editor:

```sql
insert into admins (id)
select id from auth.users where email = 'JOUW-ADRES'
on conflict do nothing;
```

Er moet één rij bij komen. Ga daarna naar `/admin`. Iemand weer verwijderen:
`delete from admins where id = (select id from auth.users where email = '...');`

## Terug naar de oude versie

**De app: 1 minuut.** Vercel > Deployments > de vorige productieversie >
"Instant Rollback". Klaar. De database blijft zoals hij is; de oude app werkt
daarop. Lopende kamers lopen door, behalve kamers in de modus Getuigen: die
bestond in de oude versie niet, dus die groepen beginnen opnieuw.

Zet na een rollback geen nieuwe versie live door iets anders samen te voegen
voordat het probleem gevonden is; Vercel koppelt automatisch publiceren na een
rollback eerst los.

**De inhoud.** Eén slechte zaak haal je in `/admin` offline. Wil je de 24 oude
raadsels terug in de roulatie:

```sql
update puzzles set retired_at = null
where not is_community and retired_at is not null and slug is null;
```

**De database: alleen als er gegevens kapot zijn.** De migraties voegen dingen
toe en gooien niets van spelers weg, dus terugzetten is bijna nooit nodig. Een
back-up terugzetten wist alles wat er sindsdien is gemaakt. Doe dat dus alleen
bij echte schade, en maak eerst nog een back-up van de huidige toestand.

## De eerste week

- Kijk dagelijks in `/admin`: open meldingen, en hoeveel weekzaken er klaarstaan.
- Supabase > Reports > Realtime: blijft het aantal verbindingen onder de limiet?
- Supabase > Logs: zoek op `error`.

## Hoe dit is getest

Lokaal, met het echte schema van `main`, de oude raadsels en nagemaakte
spelersgegevens. De migraties zijn uitgevoerd **terwijl er in de oude app een
spel liep**: samen minder dan een seconde, het spel ging door, daarna nam de
nieuwe app dezelfde kamer over, en alle stemmen, statistieken, favorieten en
raadsels van spelers stonden er nog. Niet getest: de echte productiedatabase,
want daar is geen toegang toe geweest.

## Back-up op het gratis abonnement

Op een computer met Docker en Node, met de verbindingsregel uit Supabase >
Connect > Session pooler:

```bash
npx supabase db dump --db-url "postgresql://..." -f schema-voor.sql
npx supabase db dump --db-url "postgresql://..." --data-only -f data-voor.sql
```

Bewaar de bestanden veilig: er staan e-mailadressen in.

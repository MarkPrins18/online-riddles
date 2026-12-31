# Supabase-instellingen voor het optionele account-systeem

Deze stappen horen bij de "Account koppelen"-feature (`components/account/`,
`lib/supabase/accountAuth.ts`). Ze gebeuren allemaal in het **Supabase
dashboard**, niet in deze codebase, en zijn dus niet via een commit af te
vinken.

Het account-systeem heeft één inlogmethode: een code per e-mail
("Code per e-mail" in de account-modal, `MagicLinkTab.tsx`). Er is bewust
géén wachtwoord-optie meer (verwijderd tijdens de production-readiness
pass — zie CLAUDE.md item 9) — die vereiste een aparte "mode" (account
maken vs. inloggen op nieuw device) en een klik-door-bevestigingsmail, wat
zowel voor spelers als voor het e-mailsjabloon-beheer verwarrend bleek.
Eén flow, geen keuzes: Supabase beslist zelf bij het invullen van de code
of dit een nieuw account is of een bestaand account waarop wordt ingelogd.

## Wat werkt al zonder onderstaande stappen

Anoniem spelen, browsen en zaken maken. Inloggen met een code werkt **nog
niet**: Supabase's standaardmails bevatten alleen een link en geen code,
terwijl de app om de code vraagt. Stap 2 is dus verplicht. (Eerder stond hier
dat het zonder configuratie werkte; dat klopte niet.)

## Stap 1 — Custom SMTP instellen (aanbevolen voor productie)

Supabase's gratis laag limiteert auth-e-mails (waaronder deze
inlog-codes) tot **2 per uur** zolang je de standaard-mailer gebruikt —
te weinig zodra er meerdere spelers tegelijk inloggen. Los dat op met een
eigen SMTP-provider:

1. Maak een gratis account bij een SMTP-provider, bijv.
   [Resend](https://resend.com) (3000 mails/maand gratis).
2. Verifieer daar je eigen domein (Domains-tab → DNS-records toevoegen bij
   je registrar) zodat je vanaf een adres op dat domein kunt versturen
   (bijv. `noreply@jouwdomein.nl`) — nodig voor betrouwbare bezorging bij
   willekeurige spelers.
3. Haal je SMTP-gegevens op: host `smtp.resend.com`, poort `465`,
   gebruikersnaam `resend`, wachtwoord = je Resend API-key.
4. Ga in het Supabase dashboard naar **Authentication → Emails → Settings**
   (of de "Set up SMTP"-knop bovenaan de Email Templates-pagina), zet
   **Enable Custom SMTP** aan en vul die gegevens in.

Dit ontgrendelt ook het bewerken van de e-mailsjablonen op de gratis laag
(banner: *"Set up custom SMTP to edit templates"*).

## Stap 2: twee sjablonen aanpassen (verplicht)

Supabase kiest zelf welk sjabloon het stuurt, en gebruikt er twee:

- **Confirm sign up**: iemand gebruikt dit e-mailadres voor het eerst.
- **Magic Link**: iemand heeft al een account en logt opnieuw in.

Doe bij allebei hetzelfde (**Authentication → Emails**):

1. Klik op **Source**.
2. Zet de code erin en haal de link weg, bijvoorbeeld:

   ```html
   <h2>Je code voor Detective Nights</h2>
   <p>Your code for Detective Nights</p>
   <p style="font-size:28px;letter-spacing:4px"><strong>{{ .Token }}</strong></p>
   <p>Vul deze code in op de site. Niet aangevraagd? Dan hoef je niets te doen.<br>
   Enter this code on the site. Didn't ask for it? You can ignore this email.</p>
   ```

3. **Save changes**.

De link moet weg omdat de app er niets mee doet: wie erop klikt, komt niet
ingelogd op de site terecht, en sommige mailprogramma's openen links vanzelf
en verbruiken daarmee de code. "Change Email Address" wordt niet gebruikt.

Gecontroleerd tegen een lokale Supabase met e-mailbevestiging aan (de
standaard op een echt project): zonder deze stap komt er bij een nieuw adres
geen code, met deze stap werken een nieuw en een bestaand account allebei.

Een URL Configuration-stap is niet nodig.

De lengte van `{{ .Token }}` zelf (**Authentication → Providers → Email
→ "OTP Length"**, standaard 6, instelbaar per project) staat los van deze
sjabloon-stap — de code-invoer in `MagicLinkTab.tsx` gaat bewust niet uit
van een vaste lengte, dus wijzig deze instelling gerust zonder dat de app
erop moet worden aangepast.

## Testen

Test met een adres dat nog nooit is gebruikt én daarna nog eens met hetzelfde
adres; dat zijn de twee sjablonen.

1. Open de app, ga naar de community-tab of `/profile` → "Account" →
   vul een e-mailadres in → "Stuur code".
2. Check de inbox van dat e-mailadres — de mail moet de code
   duidelijk tonen.
3. Vul de code in de app in → "Bevestigen".
4. De "Account"-knop zou nu je e-mailadres moeten tonen in plaats van
   "Account", zonder pagina-herlaad nodig (de modal ververst zijn eigen
   status direct na een geslaagde verificatie).
5. Had je al gespeeld voordat je inlogde? Dan staan je zaken en "Zaken die je
   al kent" op `/profile` er nog. Supabase maakt bij het inloggen een nieuwe
   gebruiker aan; `start_handover`/`finish_handover` in de database zetten
   alles over van de anonieme speler naar het account.

## Account verwijderen

Dat doet een speler zelf op `/profile`, met het eigen e-mailadres als
bevestiging (`delete_my_account`). Er is niets voor in te stellen.

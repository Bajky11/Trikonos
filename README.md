# Trikonos

Plán propojení aplikací: [Integrace frontendu a backendu](docs/integrace-frontend-backend.md).

## Start

docker compose -f docker-compose.dev.yaml up --build

## React frontend

Nová aplikace je ve složce [`frontend2`](frontend2/README.md) (Vite+, React,
TypeScript, MUI a Bun). Spuštění: v `frontend2` spusť `bun install` a `bun run dev`.
Konfiguraci, katalog a jeho číselníky načítá přímo z backendu přes
TanStack Query a klienta generovaného Orvalem. Administrace motivů, variant, fotografií
a katalogových číselníků je také napojená. Vlastní potisk používá skutečný upload
PNG/JPG, tiskové plochy v mm a košík k nacenění; ostatní administrační sekce jsou zatím demo.
Přístup do administrace vyžaduje skutečné přihlášení.
Nastavení API a generování jsou v [návodu frontendu](frontend2/README.md#api-tanstack-query-a-orval).

## Vývoj v Dockeru (hot reload)

Z kořene repozitáře spusť:

```sh
docker compose -f docker-compose.dev.yaml up --build
```

- Frontend: `http://localhost:5173` — Vite+ / React s HMR.
- Backend: `http://localhost:8000` — Django s automatickým restartem.
- PostgreSQL běží jen uvnitř Docker sítě, MailHog se nespouští.

Zdrojové soubory z `frontend2/` a `backend/` jsou připojené do kontejnerů.
Frontend používá polling pro spolehlivé sledování souborů i na Docker Desktopu.
Linuxové `node_modules` jsou v odděleném volume; hostitelské se nepoužijí.
Při změně závislostí spusť příkaz znovu s `--build`; frontend při startu také
synchronizuje balíčky podle `bun.lock`. Jednotlivé aplikace na sobě nezávisí
a browser volá backend přímo na `http://localhost:8000`, bez frontendové proxy.
Pro session přihlašování používej frontend i backend přes `localhost`,
nikoli kombinaci `127.0.0.1` a `localhost`.

E-maily se vypisují do logu backendu. Není potřeba vytvářet `.env`.
Při startu se provedou migrace a naplní výchozí data včetně vývojového
administrátora `admin@trikonos.cz` s heslem `change-me`.
Konfigurace je určená pouze pro lokální vývoj, ne pro produkci.

Databáze a nahraná média zůstávají v Docker volumes i po zastavení:

```sh
docker compose -f docker-compose.dev.yaml down
```

## Aplikační logy

Docker Compose zapíná zápis přes `APP_LOG_DIR`. Ve vývoji najdeš denní soubory v
`logs/frontend/frontend-RRRR-MM-DD.log` a `logs/backend/backend-RRRR-MM-DD.log`.
Každý řádek je jeden záznam JSON s časem v UTC a popisem události v poli `message`.
Podle hodnoty hlavičky odpovědi `X-Request-ID` dohledáš související záznamy backendu
v poli `request_id`. Chybové odpovědi API s kódem obsahují také `error_code`.
U známých chyb se do logu zapisuje bezpečný popis. Neznámé chyby mají obecné
označení, protože původní text může obsahovat osobní údaje nebo přístupový token.
Aktuální den můžeš sledovat takto

```sh
tail -F "logs/frontend/frontend-$(date -u +%F).log" "logs/backend/backend-$(date -u +%F).log"
```

V produkci přetrvají soubory ve svazcích `frontend_logs` a `backend_logs` i při
výměně kontejneru. Poslední záznamy zobrazíš z kořene projektu

```sh
docker compose --env-file .env.production exec renderer tail -n 50 "/var/log/trikonos/frontend-$(date -u +%F).log"
docker compose --env-file .env.production exec backend tail -n 50 "/var/log/trikonos/backend-$(date -u +%F).log"
```

Soubory vznikají s prvním záznamem daného dne. Uchovává se dnešek a šest předchozích
kalendářních dnů UTC. Frontend kontroluje stáří při startu a každou hodinu, backend
při prvním zápisu každého dne. V produkci backend pravidelně dostává kontrolní požadavky.

- Frontend zaznamenává požadavky na stránky, chyby serverového vykreslování a
  neodchycené chyby JavaScriptu v prohlížeči. Hlášení prohlížeče obsahují jen druh chyby,
  část webu, číslo řádku a sloupce, pokud jsou dostupné. Limit je pět hlášení na načtení
  stránky a 60 za minutu na proces serveru.
- Backend zaznamenává metodu, šablonu trasy, stav HTTP, dobu zpracování a aplikační
  varování a chyby. U výjimek ukládá typ a místo v kódu. Záznamy požadavků neobsahují
  tělo, cookies, hodnoty parametrů ani přístupové tokeny z adresy.
- Výstup kontejnerů včetně Nginxu a plánovaných úloh je samostatně v
  `docker compose logs`. Docker pro něj drží nejvýše tři soubory po 10 MB na kontejner.
  Konzolový výstup může obsahovat celé adresy nebo citlivé údaje. Před sdílením jej zkontroluj.

## Produkční Docker Compose

Frontend se sestaví pomocí Bun/Vite+. Nginx obsluhuje statické soubory a pro HTML,
`/robots.txt` a `/sitemap.xml` používá interní službu `renderer` (Node 24).
Ta čte veřejný katalog přímo přes interní síť backendu. Do prohlížeče předá
základní HTML a načtená data, ze kterých React sestaví interaktivní stránku.
Backend používá Gunicorn, PostgreSQL a vlastní Nginx pro API, statické soubory
a média. Prohlížeč dál volá API přímo. Nasazuj frontend a renderer společně
ze stejného buildu se stejnou hodnotou `VITE_API_BASE_URL`.

### SEO a kontrola před přepnutím domény

- `FRONTEND_URL` nastav na veřejný origin bez cesty. Na ostrém obchodě použij
  `https://www.trikonos.cz` a na vnější proxy přesměruj ostatní varianty
  na tento origin. Zachovej hlavičku Host. Renderer posílá `X-Robots-Tag: noindex`
  mimo domény trikonos.cz a www.trikonos.cz i při neshodě hostitele s konfigurací.
  Toto opatření nenahrazuje ochranu testovacího prostředí přihlášením.
- Sitemapu sestavuje renderer při požadavku s pětiminutovou mezipamětí.
  Prázdný katalog a prázdné kategorie vynechá. Po importu ověř slugy, výchozí
  ceny a fotografie. Původní produktové adresy vyžadují samostatné párování.
  Soubor `docs/seo-migrace.csv` je pracovní návrh, není zdrojem pravidel.
- Lokální Vite obsluhuje klientskou aplikaci. Serverové odpovědi otestuješ
  ve `frontend2` pomocí `bun run build && node --test tests/renderer.mjs`
  s Node 24 a testovacím API. Po nasazení zkontroluj HTTP stav, HTML a robots
  přes veřejnou doménu před odesláním sitemapy do Search Console.

### První spuštění

```sh
cp .env.example .env.production
```

V `.env.production` doplň **dva různé náhodné klíče** do `DJANGO_SECRET_KEY`
a `POSTGRES_PASSWORD` (např. pro každý zvlášť spusť `openssl rand -hex 32`)
a nastav `DJANGO_ALLOWED_HOSTS` na skutečnou doménu backendu bez `https://`.
Soubor se nesmí commitovat; Compose bez povinných hodnot odmítne start.

```sh
docker compose --env-file .env.production -f docker-compose.yaml up -d --build
```

- Frontend: `http://127.0.0.1:8080` (port lze změnit přes `FRONTEND_PORT`).
- Interní vstup backendu: `http://127.0.0.1:8000` (`BACKEND_PORT`).
- Databáze ani Gunicorn nejsou publikované přímo na hostitele.
- Migrace a `collectstatic` se spustí automaticky. **Demo seed se nespouští**
  a nevytváří se účet s výchozím heslem. První backendový účet založ příkazem:

```sh
docker compose --env-file .env.production -f docker-compose.yaml exec backend python manage.py createsuperuser
```

V `.env.production` nastav `VITE_API_BASE_URL` na veřejný HTTPS origin backendu
a `FRONTEND_ORIGINS` na veřejný HTTPS origin frontendu (viz `.env.example`).
API URL je součástí buildu frontendu, po změně je nutné image znovu sestavit.
Produkční Compose bez těchto hodnot odmítne start, aby frontend omylem
nevolal `localhost` na zařízení návštěvníka.
Přihlášení je ověřené lokálně mezi různými porty; produkční domény a HTTPS
cookies je před nasazením potřeba ověřit samostatně.

Nenapojené části administrace stále používají testovací data. Login v patičce
a `/prihlaseni` používají skutečnou autentizaci backendu; `/admin` je chráněné.
Konfigurace, katalogové číselníky, kategorie i motivy se načítají ze skutečného API.
V `/admin/produkty` lze spravovat motivy, jejich povolené varianty a fotografie
včetně pořadí. `/admin/ciselniky` spravuje kategorie, barvy, střihy, typy oblečení
a tiskové plochy; velikosti jsou pevný seznam backendu pouze pro čtení.
`/admin/objednavky` používá skutečný seznam, filtry a detail. Umožňuje upravit
adresy/dopravu, nacenit položky, potvrdit cenu zákazníkovi a evidovat platbu nebo
změnit povolený stav. Evidence platby neprovádí bankovní operaci.
`/admin/vyroba` čte výrobní souhrny a podklady; detail nabízí výrobní list,
expedici Packety, PDF štítek a přeposlání e-mailů podle existujícího API.
Nejasné vytvoření zásilky vyžaduje ověření přímo u Packety před novým pokusem.
Statistiky přehledu zůstávají demo. Backendové funkce, které API nemá,
v této integraci nedoprogramováváme.
`/admin/klienti` podporuje zákaznický seznam, detail, úpravy kontaktu, historii
objednávek a globální CSV souhlasících e-mailů. Součet cen není součet úhrad;
souhlas nemá v API historii ani audit. Zákaznické záznamy nejsou přihlašovací účty.
`/admin/uzivatele` spravuje administrátorské účty a posílá pozvánky pro nastavení
hesla. `/admin/heslo` mění vlastní heslo, `/zapomenute-heslo` a e-mailový vstup
`/admin/nastavit-heslo` obsluhují obnovu. SMTP je nutné ověřit samostatně.
Hlavička nabízí globální hledání, `/admin/objednavky/nova` samostatnou ruční
objednávku. V detailu lze opravit geometrii podkladu a v číselnících uložit pořadí
všech položek. Nové backendové funkce se kvůli těmto rozhraním nepřidávaly.
`/kosik` umožňuje změnit množství, odebrat položky a ověřit aktuální ceny i dostupnost
katalogu i nových vlastních potisků přes `/cart/validate`. Košík zůstává lokální;
smíšená objednávka bude celá k nacenění. `/pokladna` podporuje převod/dobírku,
osobní odběr/doručení na adresu v ČR a skutečné odeslání objednávky. Bez nastaveného
`SHOP_TERMS_URL` je odeslání ve frontendu zablokované; schválené podmínky zatím nejsou připravené.
Potvrzení a zákaznický detail jsou na `/objednavka`, včetně odkazů z e-mailu.
`/stav-objednavky` dohledá objednávku podle čísla a e-mailu; `/kontakt` posílá dotazy
a týmové poptávky. Kontakt vyžaduje `SHOP_NOTIFY_EMAIL` a nakonfigurovaný e-mailový
backend; při nedostupném odesílání vrací chybu místo falešného úspěchu.

Pro provoz nastav také `FRONTEND_URL` (veřejný origin frontendu pro e-maily),
`SHOP_BANK_ACCOUNT`, kontakty, `SHOP_NOTIFY_EMAIL` a skutečné SMTP. Faktura se
splatností není v pokladně zapojená. [Comgate](docs/comgate.md) podporuje testovací i ostrou bránu.
Ostré platby zapněte v administraci až po ověření propojení a schválení obchodu.
Před nasazením je nutné maskovat tokeny v access logách a nepoužívat konzolový
e-mailový backend pro skutečné zákazníky. Podrobnosti jsou v návodu frontendu.

### HTTPS a přístup z internetu

**Compose je připravený za důvěryhodnou HTTPS reverse proxy na hostiteli**
(např. Caddy/Nginx s certifikátem pro každou doménu). Veřejnou doménu frontendu
směruj na `127.0.0.1:8080`, doménu backendu na `127.0.0.1:8000` a zachovej
veřejnou hlavičku `Host`. HTTP na veřejné straně přesměruj na HTTPS.
TLS/certifikáty tato konfigurace sama nezajišťuje.

### Raspberry: Cloudflare Tunnel a automatické nasazení

Produkční Compose připojuje pouze frontend a backendový Nginx do existující
externí sítě `bajerlukascz_network` (lze změnit přes `CLOUDFLARE_NETWORK`).
Při nasazení na jiný server musí tato síť existovat. Databáze ani Gunicorn
do sdílené sítě připojené nejsou.

Lokálně spravovaný Cloudflare Tunnel má na Raspberry konfiguraci
`/srv/shared/projects/cloudflare/config.yml` a směruje:

- `trikonos.bajerlukas.cz` → `http://trikonos-frontend:80`
- `trikonos-be.bajerlukas.cz` → `http://trikonos-backend-proxy:80`

Cloudflare přistupuje přímo přes Docker síť, nikoli přes publikované loopback
porty. Do `DJANGO_ALLOWED_HOSTS` patří `trikonos-be.bajerlukas.cz`.

Workflow `.github/workflows/deploy.yml` se spouští po pushi do `main` nebo ručně
z GitHub Actions. Používá ARM64 self-hosted runner na Raspberry a stálý klon
`/srv/shared/projects/Trikonos`. Runner musí běžet pod uživatelem s přístupem
k tomuto adresáři a Dockeru. Další SSH klíče ani GitHub Secrets nejsou potřeba;
ke stažení kódu používá dočasný token poskytnutý GitHubem.

Produkční `.env.production` je jen ve stálém klonu na Raspberry, ignorovaný Gitem.
Workflow nečistí pracovní adresář: stáhne `main` pomocí fast-forward aktualizace,
sestaví image za běhu staré verze a pak spustí kontejnery s kontrolou healthchecků.
Verzované soubory na serveru neupravuj ručně; necommitnuté změny deploy zastaví.
Deploye se nesouběží. Neúspěšný build ponechá staré kontejnery běžet, ale chyba
při startu či migraci neprovádí automatický rollback.

Porty jsou záměrně publikované jen na loopbacku. Interní backendový Nginx
předpokládá předchozí ukončení TLS a vždy přepíše `X-Forwarded-Proto` na
`https`. **Nezveřejňuj tento interní HTTP listener přímo do internetu.**
Django ponechává `DEBUG=False`, secure cookies a HTTPS bezpečnostní nastavení;
backendové přihlašování proto používej přes veřejnou HTTPS doménu.

Bez konfigurace SMTP se e-maily zapisují pouze do logu. Pro skutečné odesílání
nastav `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend` a příslušné
`EMAIL_*` hodnoty v `.env.production`.

### Zastavení a data

```sh
docker compose --env-file .env.production -f docker-compose.yaml down
```

Produkce používá vlastní Compose projekt `trikonos-production` a samostatné
volumes pro databázi, média a statické soubory. Vývojová a produkční data se
nesdílejí. `down` je ponechá; volba `down -v` by je odstranila. Vývoj a produkci
nelze současně publikovat na stejném portu backendu; případně změň produkční
`BACKEND_PORT`. Databázi a média v reálném nasazení pravidelně zálohuj.

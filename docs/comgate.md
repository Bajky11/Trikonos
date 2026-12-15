# Comgate – platba kartou v Trikonoši

Zákazník zadává kartu na hostované bráně Comgate. E-shop získá výsledek přes [Merchant API](https://apidoc.comgate.cz/api/post/) a [push notifikace](https://apidoc.comgate.cz/push-notifikace/).

## Zapnutí ostrého provozu

1. Nasaďte frontend i backend s migrací `orders/0015_comgate_live`. Produkční kontejner spouští migrace při startu. Starší objednávky a platby zůstanou testovací.
2. Ověřte schválení obchodu, přístupy a veřejnou IP podle postupu níže. V Comgate nastavte návrat pro PAID, CANCELLED i PENDING na `https://<frontend>/objednavka` a předávání výsledků metodou POST na `https://<api>/api/v1/payments/comgate/push`. Použijte skutečné produkční domény.
3. Po ověření na testovací bráně vyberte v **Administrace → Comgate** možnost **Ostrá brána Comgate**. Zkontrolujte Merchant ID a heslo, potvrďte skutečné platby a uložte. Uložení pouze změní konfiguraci. Samotné přístupy ani proměnné prostředí ostrý režim nezapnou.
4. Po aktivaci proveďte řízenou platbu malé částky. Porovnejte číslo objednávky, částku a měnu s portálem. Ověřte doručení oznámení a stav „Zaplacená“ v administraci i bez návratu zákazníka. Případnou refundaci proveďte v Comgate, změna stavu v e-shopu peníze nevrací.

## Zpracování plateb

- Košík nabízí kartu pro katalogové zboží. V ostrém režimu pokladna posílá `cardLive: true`. Při nesouladu režimů server založení objednávky odmítne. Pro starou testovací objednávku nelze založit ostrou platbu.
- Po objednání zákazník přejde na bránu z potvrzení objednávky. Backend založí nejvýše jednu transakci na objednávku. Pro ostrou platbu používá `test=false` a cenu uloženou v haléřích. Ve stejné kartě prohlížeče se po návratu načte výsledek. Zákazník může objednávku také otevřít z e-mailu.
- Návrat i oznámení vyvolají ověření přes `/v1.0/status`. Server ověří obchod, režim, částku, měnu, číslo objednávky a transakci. Ověřená ostrá platba PAID změní stav nové objednávky i platby v jedné databázové transakci. CANCELLED označí platbu jako neúspěšnou. Testy a simulace stav úhrady objednávky nemění.
- Při změně částky či stavu objednávky zůstane výsledek uložen u transakce a backend zapíše varování `requires review`. Porovnejte objednávku s portálem před expedicí. Při nejasném založení (`UNKNOWN`) vyhledejte platbu podle čísla objednávky (`refId`). Další pokus se automaticky nezakládá.

## Co potřebujeme od Comgate a pro test

V **Administrace → Comgate** (`/admin/comgate`) vyberte režim.

- **Místní simulace bez přístupů** je dostupná jen s `DJANGO_DEBUG=True`. Ve vývoji se zapne automaticky, pokud není uložené nastavení, přístupy ani zapnutá testovací brána. V košíku vyberte **Kartou online (simulace Comgate)**. Po odeslání objednávky spusťte simulaci a vyberte úspěch nebo zrušení. Funguje i pro vlastní potisk se spočítanou cenou. Vznikne běžná objednávka včetně e-mailů. Simulace nevolá Comgate a nemění stav úhrady objednávky. Pro jiný výsledek vytvořte novou objednávku.
- **Testovací brána Comgate** vyžaduje ID obchodu a heslo pro komunikaci na pozadí. Nabízí se u katalogových motivů. Uložení formuláře neověřuje spojení s bránou. Při zachování ID ponechá prázdné pole původní heslo.
- **Vypnuto** skryje kartu a zastaví zakládání plateb. Ponechte původní ID obchodu a heslo, aby backend mohl ověřit oznámení o rozpracovaných platbách.

Uložené nastavení má přednost před proměnnými prostředí. Heslo se ukládá šifrovaně. Ve vývoji je klíč v ignorovaném souboru `backend/.env.comgate-key`, mimo vývoj se odvozuje z `DJANGO_SECRET_KEY`. Při ztrátě nebo změně klíče zadejte heslo znovu.

## Test s přístupy

1. [Poptat bránu a uzavřít smlouvu](https://help.comgate.cz/docs/jak-ziskat-platebni-branu). Připravit firemní a kontaktní údaje, účet pro výplaty a doklady pro ověření totožnosti a účtu. Pro ostré schválení potřebuje e-shop HTTPS, údaje provozovatele, ceny a funkční nákup, obchodní, dodací, platební a reklamační podmínky a informace o ochraně údajů. Ověřit i [požadovaná loga](https://help.comgate.cz/docs/loga-a-udaje-na-webu) a [povinnosti PCI DSS](https://help.comgate.cz/docs/dodrzovani-standardu-pci-dss).
2. V [klientském portálu](https://app.comgate.eu/) otevřít **Integrace → Nastavení obchodů → Propojení obchodu**. Získat Merchant ID a heslo pro komunikaci na pozadí, ověřit povolené REST/POST propojení a platbu kartou v CZK. Povolit skutečnou veřejnou odchozí IP Django backendu (IP serveru/NAT, ne adresu prohlížeče ani Dockeru).
3. V nastavení propojení nastavit všechny tři návratové URL (úspěch, zrušení, čekající) na `https://<testovací-frontend>/objednavka` a **URL pro předání výsledku** na `https://<testovací-api>/api/v1/payments/comgate/push`. Na vnější proxy omezit webhook jen na aktuální [IP rozsahy Comgate](https://apidoc.comgate.cz/zabezpeceni). Bez veřejného HTTPS backendu Comgate webhook z internetu nedoručí. Nelogovat tělo webhooku, API hesla, celé odpovědi providera ani cesty s přístupovými tokeny objednávky.
4. Na **odděleném testovacím prostředí** spustit migrace, nastavit `SHOP_TERMS_URL` a v administraci nastavit testovací bránu. Alternativně před prvním uložením v administraci doplnit na backendu `COMGATE_TEST_ENABLED=true`, `COMGATE_MERCHANT` a `COMGATE_SECRET`. Oba Compose soubory proměnné předávají backendu; po změně prostředí kontejner znovu vytvořit. Secret nedávat do frontendu (`VITE_*`), Git repozitáře ani chatu. Test nepouštět na ostrém e-shopu: objednávky a jejich e-maily používají běžný tok aplikace.
5. Projít kartu, zrušení a čekající stav přes virtuálního poskytovatele. V portálu ověřit [testovací platby a logy](https://help.comgate.cz/docs/navod-k-pouziti), zvlášť doručení webhooku a ověření `/status`. Zkusit také návrat bez webhooku, opakované hlášení výsledku a výpadek při založení. Pro test nepoužívat skutečné údaje karty.

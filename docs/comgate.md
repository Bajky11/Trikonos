# Comgate – platba kartou v Trikonoši

Pro první verzi používáme **hostovanou bránu s přesměrováním**. Údaje o kartě a 3-D Secure řeší Comgate; React ani Django je nepřijímají. Pokud později budeme chtít kartu, Apple Pay nebo Google Pay přímo v pokladně, alternativou je [Comgate Web Checkout SDK](https://apidoc.comgate.cz/checkout/uvod). Pro první verzi není SDK ani iframe potřeba.

## Co už je implementováno

- **Frontend:** `/kosik` a `/pokladna` nabízejí „Kartou online (test)“ jen pokud ji backend inzeruje a košík nečeká na nacenění. Po uložení objednávky `/objednavka` nabídne přechod na bránu. Po návratu ve stejné kartě načte ověřený výsledek z backendu; bez uloženého přístupu lze objednávku otevřít z e-mailu nebo dohledat. Návratová URL sama nic nepotvrzuje.
- **Backend:** `POST /orders` nezakládá platbu, jen uloží objednávku s ověřenou cenou. `POST /orders/access/{token}/card-payment` založí jednu testovací transakci přes [HTTP POST API v1.0](https://apidoc.comgate.cz/api/post/) (`prepareOnly=true`, `test=true`, `CARD_ALL`, CZK v haléřích z uložené objednávky). Uloží `transId` a URL od Comgate. Při opakovaném volání nevznikne další platba. Při nejasném výsledku zakládání zůstane pokus `UNKNOWN`; nevytvářejte automaticky další, nejdřív ho prověřte podle čísla objednávky (`refId`) v portálu.
- **Ověření:** `GET /orders/access/{token}/card-payment` a `POST /payments/comgate/push` používají `/v1.0/status`. Backend kontroluje identifikátor obchodu a transakce, testovací režim, referenci, částku a měnu. Notifikace navíc musí předat správné heslo. Výsledek se ukládá odděleně od objednávky; ani úspěšný test objednávku neoznačí jako uhrazenou. Nezaplacené objednávky dál fungují podle stávajících pravidel aplikace.

## Co potřebujeme od Comgate a pro test

V **Administrace → Comgate** (`/admin/comgate`) vyberte režim.

- **Místní simulace bez přístupů** je dostupná jen s `DJANGO_DEBUG=True`. Ve vývoji se zapne automaticky, pokud není uložené nastavení, přístupy ani zapnutá testovací brána. V košíku vyberte **Kartou online (simulace Comgate)**. Po odeslání objednávky spusťte simulaci a vyberte úspěch nebo zrušení. Funguje i pro vlastní potisk se spočítanou cenou. Vznikne běžná objednávka včetně e-mailů. Simulace nevolá Comgate a nemění stav úhrady objednávky. Pro jiný výsledek vytvořte novou objednávku.
- **Testovací brána Comgate** vyžaduje ID obchodu a heslo pro komunikaci na pozadí. Nabízí se u katalogových motivů. Uložení formuláře neověřuje spojení s bránou. Při zachování ID ponechá prázdné pole původní heslo.
- **Vypnuto** skryje kartu a zastaví komunikaci s bránou. Před změnou režimu nebo obchodu dokončete rozpracované platby.

Uložené nastavení má přednost před proměnnými prostředí. Heslo se ukládá šifrovaně. Ve vývoji je klíč v ignorovaném souboru `backend/.env.comgate-key`, mimo vývoj se odvozuje z `DJANGO_SECRET_KEY`. Při ztrátě nebo změně klíče zadejte heslo znovu.

## Test s přístupy

1. [Poptat bránu a uzavřít smlouvu](https://help.comgate.cz/docs/jak-ziskat-platebni-branu). Připravit firemní a kontaktní údaje, účet pro výplaty a doklady pro ověření totožnosti a účtu. Pro ostré schválení potřebuje e-shop HTTPS, údaje provozovatele, ceny a funkční nákup, obchodní, dodací, platební a reklamační podmínky a informace o ochraně údajů. Ověřit i [požadovaná loga](https://help.comgate.cz/docs/loga-a-udaje-na-webu) a [povinnosti PCI DSS](https://help.comgate.cz/docs/dodrzovani-standardu-pci-dss).
2. V [klientském portálu](https://app.comgate.eu/) otevřít **Integrace → Nastavení obchodů → Propojení obchodu**. Získat Merchant ID a heslo pro komunikaci na pozadí, ověřit povolené REST/POST propojení a platbu kartou v CZK. Povolit skutečnou veřejnou odchozí IP Django backendu (IP serveru/NAT, ne adresu prohlížeče ani Dockeru).
3. V nastavení propojení nastavit všechny tři návratové URL (úspěch, zrušení, čekající) na `https://<testovací-frontend>/objednavka` a **URL pro předání výsledku** na `https://<testovací-api>/api/v1/payments/comgate/push`. Na vnější proxy omezit webhook jen na aktuální [IP rozsahy Comgate](https://apidoc.comgate.cz/zabezpeceni). Bez veřejného HTTPS backendu Comgate webhook z internetu nedoručí. Nelogovat tělo webhooku, API hesla, celé odpovědi providera ani cesty s přístupovými tokeny objednávky.
4. Na **odděleném testovacím prostředí** spustit migrace, nastavit `SHOP_TERMS_URL` a v administraci nastavit testovací bránu. Alternativně před prvním uložením v administraci doplnit na backendu `COMGATE_TEST_ENABLED=true`, `COMGATE_MERCHANT` a `COMGATE_SECRET`. Oba Compose soubory proměnné předávají backendu; po změně prostředí kontejner znovu vytvořit. Secret nedávat do frontendu (`VITE_*`), Git repozitáře ani chatu. Test nepouštět na ostrém e-shopu: objednávky a jejich e-maily používají běžný tok aplikace.
5. Projít kartu, zrušení a čekající stav přes virtuálního poskytovatele. V portálu ověřit [testovací platby a logy](https://help.comgate.cz/docs/navod-k-pouziti), zvlášť doručení webhooku a ověření `/status`. Zkusit také návrat bez webhooku, opakované hlášení výsledku a výpadek při založení. Pro test nepoužívat skutečné údaje karty.

## Co zbývá před ostrým provozem

- **Frontend:** nabídnout ostrou metodu až po schválení a aktivaci; doplnit jasný postup po zrušení/expiraci a obnovení platby bez nové objednávky. Rozhodnout, zda má být karta dostupná i po nacenění vlastního potisku, a případně ji přidat do potvrzovacího e-mailu/detailu.
- **Backend:** oddělit test a produkci v konfiguraci i v uložených transakcích. Transakčně převést pouze ověřené ostré `PAID` na úhradu objednávky a zajistit, že výroba/expedice poběží jen jednou. Vyřešit změnu ceny, storno a pozdní úhradu, bezpečný další pokus, refundace a párování výplat. Přidat pravidelné dohledání uvízlých plateb, provozní upozornění a přehled `transId` v administraci. Ruční změna stavu objednávky dnes Comgate nevolá.
- **Nasazení:** otestovat skutečné propojení na stagingu, nechat Comgate schválit ostré spuštění a po aktivaci ověřit řízenou ostrou platbu, účetní párování a refundaci. Samotná změna proměnné prostředí ostré platby nezapne – kód nyní používá výhradně `test=true`.

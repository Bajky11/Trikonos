export const pickup = {
  street: "Královédvorská 249",
  city: "Trutnov",
  postalCode: "541 01",
  phone: "+420 777 563 613",
};
export const phoneHref = "tel:" + pickup.phone.replaceAll(" ", "");
export const address = `${pickup.street}, ${pickup.postalCode} ${pickup.city}`;
export const mapHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export const faqs = [
  [
    "Jak si objednám tričko z kolekce?",
    "Vyberte si motiv, střih, barvu a velikost. Tričko přidejte do košíku a v pokladně zvolte dopravu a způsob platby.",
    "/tricka",
    "Prohlédnout kolekci",
  ],
  [
    "Jak objednám tričko s vlastním potiskem?",
    "V editoru vyberte tričko a nahrajte obrázek ve formátu PNG nebo JPG do 20 MB. V náhledu upravte velikost a umístění potisku. Po přidání návrhu do košíku uvidíte výslednou cenu.",
    "/vlastni-potisk",
    "Vytvořit vlastní potisk",
  ],
  [
    "Jak vyberu správnou velikost?",
    "Položte tričko, které vám dobře sedí, na rovnou plochu. Změřte šířku mezi podpažími a délku od ramene ke spodnímu lemu. Pošlete nám oba rozměry a vybraný střih. Pomůžeme vám s výběrem.",
    "/kontakt",
    "Poradit se o velikosti",
  ],
  [
    "Můžu objednat trička pro celý tým?",
    "Ano. V kontaktním formuláři vyberte poptávku pro tým. Napište nám, kolik triček potřebujete, jaký potisk si představujete a kdy chcete mít trička připravená.",
    "/kontakt",
    "Poptat trička pro tým",
  ],
  [
    "Kde zjistím stav objednávky?",
    "Připravte si číslo objednávky z potvrzovacího e-mailu a e-mailovou adresu, kterou jste uvedli při nákupu. Stačí zadat oba údaje a zobrazí se aktuální stav.",
    "/stav-objednavky",
    "Zjistit stav objednávky",
  ],
  [
    "Odkud jsou motivy?",
    "Motivy navrhujeme v Krkonoších. Inspiraci hledáme na horských cestách i v lesích kolem nás. Tady v Krkonoších trička také tiskneme.",
  ],
] as const;

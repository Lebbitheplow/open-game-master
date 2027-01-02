import type { TableLanguage } from "../schemas/game-settings-options.ts";

// What people are to each other, as each table language says it: read beside a
// name ("his sisters Pim and Dorrit") so that a plan gives nobody's sister to
// somebody else as a daughter (src/lib/dm/hero-kin-logic.ts). A word that ends
// in * stands for every form that opens on it. `sibling` and `child` are the
// words of a language that does not say which.

export type Kin = "sister" | "brother" | "sibling" | "daughter" | "son" | "child" | "mother" | "father" | "wife" | "husband" | "aunt" | "uncle" | "niece" | "nephew" | "cousin" | "grandmother" | "grandfather";

const WORDS: Record<TableLanguage, Partial<Record<Kin, string>>> = {
  english: { sister: "sister*", brother: "brother*", daughter: "daughter*", son: "son sons", mother: "mother*", father: "father*", wife: "wife wives", husband: "husband*", aunt: "aunt aunts", uncle: "uncle uncles", niece: "niece*", nephew: "nephew*", cousin: "cousin*", grandmother: "grandmother*", grandfather: "grandfather*" },
  danish: { sister: "søster* søstre*", brother: "bror broren brødre*", daughter: "datter* døtre*", son: "søn sønnen sønner*", mother: "mor moren moder* mødre*", father: "far faren fader* fædre*", wife: "kone konen hustru*", husband: "ægtemand* mand manden", aunt: "tante* moster* faster*", uncle: "onkel* farbror* morbror*", niece: "niece*", nephew: "nevø*", cousin: "fætter* kusine*", grandmother: "bedstemor* mormor* farmor*", grandfather: "bedstefar* morfar* farfar*" },
  dutch: { sister: "zus zussen zuster*", brother: "broer* broeder*", daughter: "dochter*", son: "zoon zonen zoons", mother: "moeder*", father: "vader*", wife: "echtgenote*", husband: "echtgenoot*", aunt: "tante*", uncle: "oom ooms", niece: "nicht nichten", nephew: "neef neven", grandmother: "grootmoeder* oma", grandfather: "grootvader* opa" },
  finnish: { sister: "sisko* sisar* siskon*", brother: "veli veljen velje*", daughter: "tytär* tyttär* tyttäre*", son: "poika pojan poja* poika*", mother: "äiti* äidin*", father: "isä isän isänsä isäni", wife: "vaimo*", husband: "aviomies* aviomiehe*", aunt: "täti* tädi*", uncle: "setä* sedä* eno enon", cousin: "serkku* serku*", grandmother: "isoäiti* isoäidi* mummo*", grandfather: "isoisä* ukki" },
  french: { sister: "sœur* soeur*", brother: "frère*", daughter: "fille filles", son: "fils", mother: "mère*", father: "père*", wife: "épouse* femme", husband: "mari époux", aunt: "tante*", uncle: "oncle*", niece: "nièce*", nephew: "neveu*", cousin: "cousin*", grandmother: "grand-mère* grands-mères", grandfather: "grand-père* grands-pères" },
  german: { sister: "schwester*", brother: "bruder* brüder*", daughter: "tochter* töchter*", son: "sohn sohnes sohne söhne*", mother: "mutter* mütter*", father: "vater* väter*", wife: "ehefrau* frau", husband: "ehemann* gatte* mann", aunt: "tante*", uncle: "onkel*", niece: "nichte*", nephew: "neffe*", cousin: "cousin* vetter* base", grandmother: "großmutter* großmütter* oma", grandfather: "großvater* großväter* opa" },
  hungarian: { sister: "nővér* húg húga húgo*", brother: "báty* öccs* öcs", sibling: "testvér*", daughter: "lánya lányai lányá*", son: "fia fiai fiú fiá*", mother: "anyja anyju* anya édesany*", father: "apja apju* apa édesap*", wife: "feleség*", husband: "férje férjé*", aunt: "nagynén*", uncle: "nagybáty* nagybácsi*", niece: "unokahúg*", nephew: "unokaöcs* unokaöccs*", cousin: "unokatestvér*", grandmother: "nagyany*", grandfather: "nagyap*" },
  indonesian: { sibling: "kakak* adik* saudara* saudari*", daughter: "putri putrinya", son: "putra putranya", child: "anak anaknya", mother: "ibu ibunya", father: "ayah ayahnya bapak bapaknya", wife: "istri istrinya", husband: "suami suaminya", aunt: "bibi bibinya", uncle: "paman pamannya", cousin: "sepupu*", grandmother: "nenek neneknya", grandfather: "kakek kakeknya" },
  irish: { sister: "deirfiúr* dheirfiúr* deirfiúracha* siúr", brother: "deartháir* dheartháir* deartháireacha*", daughter: "iníon* n-iníon*", son: "mac mhac mic", mother: "máthair* mháthair*", father: "athair hathair", wife: "bhean bean", husband: "fear fhear", aunt: "aintín* haintín*", uncle: "uncail* huncail*", niece: "neacht*", nephew: "nia", cousin: "col chol", grandmother: "seanmháthair* sheanmháthair*", grandfather: "seanathair* sheanathair*" },
  italian: { sister: "sorell*", brother: "fratell*", daughter: "figlia figlie", son: "figlio figli", mother: "madre madri", father: "padre padri", wife: "moglie mogli", husband: "marito mariti", aunt: "zia zie", uncle: "zio zii", cousin: "cugin*", grandmother: "nonna nonne", grandfather: "nonno nonni" },
  norwegian: { sister: "søster* søstre*", brother: "bror broren brødre*", daughter: "datter* døtre*", son: "sønn* sønne*", mother: "mor moren mødre*", father: "far faren fedre*", wife: "kone kona konen", husband: "ektemann* mann mannen", aunt: "tante*", uncle: "onkel*", niece: "niese*", nephew: "nevø*", cousin: "fetter* kusine*", grandmother: "bestemor* mormor* farmor*", grandfather: "bestefar* morfar* farfar*" },
  portuguese: { sister: "irmã irmãs", brother: "irmão irmãos", daughter: "filha filhas", son: "filho filhos", mother: "mãe mães", father: "pai pais", wife: "esposa esposas mulher", husband: "marido* esposo", aunt: "tia tias", uncle: "tio tios", niece: "sobrinha*", nephew: "sobrinho*", cousin: "primo primos prima primas", grandmother: "avó avós", grandfather: "avô avôs" },
  russian: { sister: "сестр* сёстр* сестёр*", brother: "брат брата брату братом брате братья братьев", daughter: "дочь дочер*", son: "сын сына сыну сыном сыне сыновья сыновей", mother: "мать матер*", father: "отец отца отцу отцом отце", wife: "жена жены жене жену женой", husband: "муж мужа мужу мужем", aunt: "тётя тёти тёте тётю тётка тётки тетя тети", uncle: "дядя дяди дяде дядю", niece: "племянниц*", nephew: "племянник*", cousin: "кузен* кузин*", grandmother: "бабушк*", grandfather: "дедушк* дед деда" },
  spanish: { sister: "hermana hermanas", brother: "hermano hermanos", daughter: "hija hijas", son: "hijo hijos", mother: "madre madres", father: "padre padres", wife: "esposa esposas mujer", husband: "marido* esposo", aunt: "tía tías", uncle: "tío tíos", niece: "sobrina*", nephew: "sobrino*", cousin: "primo primos prima primas", grandmother: "abuela*", grandfather: "abuelo*" },
  swedish: { sister: "syster* systrar*", brother: "bror brodern bröder*", daughter: "dotter* döttrar*", son: "son sonen söner*", mother: "mor modern mamma*", father: "far fadern pappa*", wife: "hustru* fru frun", husband: "make maken man", aunt: "faster* moster* tant", uncle: "farbror* morbror*", niece: "brorsdotter* systerdotter*", nephew: "brorson* systerson*", cousin: "kusin*", grandmother: "mormor* farmor*", grandfather: "morfar* farfar*" },
  turkish: { sister: "ablası abla ablam", brother: "ağabey* abisi abi", sibling: "kardeş*", daughter: "kızı", son: "oğlu oğul", mother: "annesi anne annem", father: "babası baba babam", wife: "karısı eşi", husband: "kocası", aunt: "teyze* hala halası", uncle: "amca* dayı dayısı", niece: "yeğen*", cousin: "kuzen*", grandmother: "büyükanne* nine ninesi", grandfather: "büyükbaba* dede dedesi" },
};

const readers = new Map<TableLanguage, (word: string) => Kin | null>();

// What a word says somebody is to somebody, in this language, or null.
export function kinWord(word: string, language: TableLanguage): Kin | null {
  let read = readers.get(language);
  if (!read) {
    const entries = (Object.entries(WORDS[language]) as Array<[Kin, string]>).flatMap(([kin, forms]) => forms.split(" ").map((form) => [form.replace("*", ""), form.endsWith("*"), kin] as const));
    read = (spoken) => entries.find(([form, opens]) => spoken === form || (opens && spoken.startsWith(form)))?.[2] ?? null;
    readers.set(language, read);
  }
  return read(word.normalize("NFC").toLocaleLowerCase(language === "turkish" ? "tr" : undefined));
}

// Whether two such words can both be true of one person beside one other.
export function kinAgrees(a: Kin, b: Kin): boolean {
  const loose = (one: Kin, other: Kin) => (one === "sibling" && (other === "sister" || other === "brother")) || (one === "child" && (other === "daughter" || other === "son"));
  return a === b || loose(a, b) || loose(b, a);
}

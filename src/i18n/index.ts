import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import * as Localization from "expo-localization";
import ar from "./locales/ar.json";
import cs from "./locales/cs.json";
import da from "./locales/da.json";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fi from "./locales/fi.json";
import fr from "./locales/fr.json";
import hi from "./locales/hi.json";
import hu from "./locales/hu.json";
import id from "./locales/id.json";
import it from "./locales/it.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";
import lt from "./locales/lt.json";
import nl from "./locales/nl.json";
import no from "./locales/no.json";
import pl from "./locales/pl.json";
import pt from "./locales/pt.json";
import ru from "./locales/ru.json";
import sk from "./locales/sk.json";
import sl from "./locales/sl.json";
import sr from "./locales/sr.json";
import sv from "./locales/sv.json";
import tl from "./locales/tl.json";
import tr from "./locales/tr.json";
import uk from "./locales/uk.json";
import vi from "./locales/vi.json";
import zh from "./locales/zh.json";
import { pickLanguage } from "./languages";

const locales: Record<string, object> = { ar, cs, da, de, en, es, fi, fr, hi, hu, id, it, ja, ko, lt, nl, no, pl, pt, ru, sk, sl, sr, sv, tl, tr, uk, vi, zh };

i18n.use(initReactI18next).init({
  resources: Object.fromEntries(Object.entries(locales).map(([code, translation]) => [code, { translation }])),
  lng: pickLanguage(Localization.getLocales().map(l => l.languageCode), Object.keys(locales)),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  react: { useSuspense: false }
});

export default i18n;

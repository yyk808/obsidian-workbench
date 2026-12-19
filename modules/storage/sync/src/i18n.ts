import merge from "lodash/merge";
import Mustache from "mustache";
import { moment } from "obsidian";


import { LANGS as LANGS_BASIC } from "./langs";

const LANGS = LANGS_BASIC;

export type LangType = keyof typeof LANGS;
export type LangTypeAndAuto = LangType | "auto";
export type TransItemType = keyof (typeof LANGS)["en"];

export class I18n {
  lang: LangTypeAndAuto;
  readonly saveSettingFunc: (tolang: LangTypeAndAuto) => Promise<void>;
  constructor(
    lang: LangTypeAndAuto,
    saveSettingFunc: (tolang: LangTypeAndAuto) => Promise<void>
  ) {
    this.lang = lang;
    this.saveSettingFunc = saveSettingFunc;
  }
  async changeTo(anotherLang: LangTypeAndAuto) {
    this.lang = anotherLang;
    await this.saveSettingFunc(anotherLang);
  }

  _get(key: TransItemType) {
    const selected = this.lang === "auto"
      ? moment.locale().toLowerCase().replaceAll("-", "_")
      : this.lang;
    const normalized = selected === "zh" || selected === "zh_hans" ? "zh_cn"
      : selected === "zh_hant" ? "zh_tw" : selected;
    const realLang: LangType = normalized in LANGS ? normalized as LangType : "zh_cn";

    const res: string =
      (LANGS[realLang] as (typeof LANGS)["en"])[key] || LANGS["en"][key] || key;
    return res;
  }

  t(key: TransItemType, vars?: Record<string, string>) {
    if (vars === undefined) {
      return this._get(key);
    }
    return Mustache.render(this._get(key), vars);
  }
}

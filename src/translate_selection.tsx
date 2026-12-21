import React from "react";
import Translate from "./youdao_translate";

export default function TranslateSelection({ fallbackText }: { fallbackText?: string }) {
  return <Translate fallbackText={fallbackText} translateSelection />;
}

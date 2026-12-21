import React from "react";
import Translate, { SelectionLaunchContext } from "./youdao_translate";

export default function TranslateSelection(props: { fallbackText?: string; launchContext?: SelectionLaunchContext }) {
  return <Translate {...props} translateSelection />;
}

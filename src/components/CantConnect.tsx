import React from "react";
import { View, Text, TouchableHighlight } from "react-native";
import { useTranslation } from "react-i18next";
import { Colors, DownloadIndex } from "../helpers";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { EmptyState } from "./EmptyState";

type Props = {
  name?: string;
  onRetry: () => void;
  onOpenDownloads: () => void;
};

export const CantConnect = ({ name, onRetry, onOpenDownloads }: Props) => {
  const { t } = useTranslation();
  const [hasDownloads, setHasDownloads] = React.useState(false);
  const [focused, setFocused] = React.useState("retry");

  React.useEffect(() => {
    let cancelled = false;
    DownloadIndex.getVerifiedEntries().then(entries => { if (!cancelled) setHasDownloads(entries.length > 0); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const button = (key: string, label: string, onPress: () => void) => (
    <TouchableHighlight
      testID={`cant-connect-${key}`}
      onPress={onPress}
      onFocus={() => setFocused(key)}
      underlayColor={Colors.pressedBackground}
      hasTVPreferredFocus={key === "retry"}
      style={{ backgroundColor: focused === key ? Colors.primary : Colors.surface, paddingVertical: DimensionHelper.hp("2%"), paddingHorizontal: DimensionHelper.wp("4%"), marginHorizontal: DimensionHelper.wp("1%"), borderRadius: 8 }}>
      <Text style={{ color: Colors.textPrimary, fontSize: DimensionHelper.wp("2%"), fontWeight: "600" }}>{label}</Text>
    </TouchableHighlight>
  );

  return (
    <View style={{ flex: 1 }} testID="cant-connect">
      <EmptyState icon="cloud-off" message={t("cantConnect.title", { name })} subMessage={t("cantConnect.help", { name })} />
      <View style={{ flexDirection: "row", justifyContent: "center", paddingBottom: DimensionHelper.hp("8%") }}>
        {button("retry", t("cantConnect.tryAgain"), onRetry)}
        {hasDownloads && button("downloads", t("cantConnect.openDownloads"), onOpenDownloads)}
      </View>
    </View>
  );
};

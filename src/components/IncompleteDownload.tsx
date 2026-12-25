import React from "react";
import { View, Text, TouchableHighlight } from "react-native";
import { useTranslation } from "react-i18next";
import { DimensionHelper } from "../helpers/DimensionHelper";
import { Colors, Styles } from "../helpers/Styles";

type Props = {
  failed: number;
  total: number;
  onRetry(): void;
  onPlay(): void;
};

// Shown instead of a Start button when some files did not download.
export const IncompleteDownload = (props: Props) => {
  const { t } = useTranslation();
  const [focused, setFocused] = React.useState<"retry" | "play">("retry");
  const button = (id: "retry" | "play", label: string, onPress: () => void) => (
    <TouchableHighlight
      testID={`incomplete-${id}-btn`}
      style={{
        width: DimensionHelper.wp("18%"),
        height: DimensionHelper.hp("7%"),
        borderRadius: 12,
        borderWidth: 2,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: focused === id ? Colors.primaryDark : Colors.surface,
        borderColor: focused === id ? Colors.primary : Colors.borderSubtle
      }}
      underlayColor={Colors.primary}
      onPress={onPress}
      onFocus={() => setFocused(id)}
      hasTVPreferredFocus={id === "retry"}
    >
      <Text style={Styles.smallWhiteText} numberOfLines={1}>{label}</Text>
    </TouchableHighlight>
  );
  // Picked here because Hermes has no Intl.PluralRules; every language file has just these two forms.
  const summaryKey = props.failed === 1 ? "incompleteDownload.summary_one" : "incompleteDownload.summary_other";
  return (
    <>
      <Text style={{ ...Styles.smallerWhiteText, color: Colors.textLight }}>{t(summaryKey, { count: props.failed, total: props.total })}</Text>
      <View style={{ flexDirection: "row", marginTop: DimensionHelper.hp("1%"), gap: DimensionHelper.wp("1%") }}>
        {button("retry", t("incompleteDownload.retry"), props.onRetry)}
        {button("play", t("incompleteDownload.playAnyway"), props.onPlay)}
      </View>
    </>
  );
};

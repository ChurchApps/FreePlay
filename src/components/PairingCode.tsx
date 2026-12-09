import React from "react";
import { View, Text } from "react-native";
import { Colors, Typography } from "../helpers";
import { DimensionHelper } from "../helpers/DimensionHelper";

type Props = {
  code: string;
  compact?: boolean;
};

export const PairingCode = ({ code, compact = false }: Props) => {
  const fontSize = compact ? DimensionHelper.wp("4%") : Typography.displayCode;
  const paddingVertical = compact ? DimensionHelper.hp("1.4%") : DimensionHelper.hp("2%");
  const paddingHorizontal = compact ? DimensionHelper.wp("1.4%") : DimensionHelper.wp("2.5%");
  const marginHorizontal = compact ? DimensionHelper.wp("0.3%") : DimensionHelper.wp("0.4%");
  const borderRadius = compact ? DimensionHelper.wp("0.8%") : DimensionHelper.wp("1%");

  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {code.split("").map((char, index) =>
        char === "-" ? (
          <Text
            key={index}
            style={{
              fontSize,
              color: Colors.textDimmed,
              alignSelf: "center",
              marginHorizontal: DimensionHelper.wp("0.4%")
            }}>
            -
          </Text>
        ) : (
          <View
            key={index}
            style={{
              backgroundColor: Colors.hoverBackground,
              borderRadius,
              paddingVertical,
              paddingHorizontal,
              marginHorizontal,
              borderWidth: 1,
              borderColor: Colors.borderAccent
            }}>
            <Text
              style={{
                fontSize,
                fontWeight: "800",
                fontFamily: "monospace",
                color: Colors.primary,
                textShadowColor: "rgba(233, 30, 99, 0.5)",
                textShadowOffset: { width: 0, height: 0 },
                textShadowRadius: compact ? 12 : 20
              }}>
              {char}
            </Text>
          </View>
        ))}
    </View>
  );
};

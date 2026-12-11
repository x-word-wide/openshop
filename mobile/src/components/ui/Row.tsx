import { View, Text } from "react-native";
import { CaretRight } from "phosphor-react-native";
import { PressableScale } from "./PressableScale";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { useLayout } from "../../lib/layout";

type RowProps = {
  label: string;
  detail?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  showChevron?: boolean;
  onPress?: () => void;
  hairline?: boolean;
  destructive?: boolean;
  disabled?: boolean;
};

/// The 64px list row. Everything tappable is a row or a full-width button.
export function Row({
  label,
  detail,
  leading,
  trailing,
  showChevron = true,
  onPress,
  hairline = false,
  destructive = false,
  disabled = false,
}: RowProps) {
  const palette = usePalette();
  const layout = useLayout();

  const content = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: layout.gutter,
        minHeight: 64,
      }}
    >
      {leading ? <View className="w-7 items-start">{leading}</View> : null}
      <View className={`flex-1 ${leading ? "ml-3" : ""}`}>
        <Text
          style={{
            fontSize: typeTokens.body.fontSize,
            lineHeight: typeTokens.body.lineHeight,
            fontWeight: "500",
            color: destructive ? palette.danger : palette.ink,
          }}
          numberOfLines={1}
        >
          {label}
        </Text>
        {detail ? (
          <Text
            style={{
              marginTop: 2,
              fontSize: typeTokens.caption.fontSize,
              lineHeight: typeTokens.caption.lineHeight,
              color: palette.ink2,
            }}
            numberOfLines={1}
          >
            {detail}
          </Text>
        ) : null}
      </View>
      {trailing ? <View className="ml-3">{trailing}</View> : null}
      {showChevron && !trailing ? (
        <CaretRight size={16} color={palette.ink3} style={{ marginLeft: 8 }} />
      ) : null}
    </View>
  );

  const body = (
    <View
      style={{
        borderBottomWidth: hairline ? 0.5 : 0,
        borderBottomColor: palette.hairline,
      }}
    >
      {content}
    </View>
  );

  if (!onPress || disabled) return body;
  return (
    <PressableScale onPress={onPress} haptic disabled={disabled} scaleTo={0.99}>
      {body}
    </PressableScale>
  );
}

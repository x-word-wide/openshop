import { useMemo, useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TextInput,
  Pressable,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  MagnifyingGlass,
  SlidersHorizontal,
  CheckCircle,
  CaretRight,
} from "phosphor-react-native";
import { ProductHero } from "../../components/ProductHero";
import { PressableScale } from "../../components/ui/PressableScale";
import { Sheet } from "../../components/ui/Sheet";
import { Money } from "../../components/ui/Money";
import { StatusDot } from "../../components/ui/StatusDot";
import { useWallet } from "../../lib/wallet";
import { nairaToKobo, shortAddress } from "../../contracts";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { gridCell, useLayout } from "../../lib/layout";
import { EmptyState } from "../../components/ui/EmptyState";

type Product = {
  id: string;
  title: string;
  price: number;
  seller: string;
  trust: number;
};

const PRODUCTS: Product[] = [
  { id: "1", title: "iPhone 13 Pro", price: 450000, seller: "@techstore", trust: 87 },
  { id: "2", title: "MacBook Air M2", price: 850000, seller: "@laptopdeals", trust: 92 },
  { id: "3", title: "Sony WH-1000XM5", price: 180000, seller: "@audiohub", trust: 78 },
  { id: "4", title: "Samsung Galaxy S24", price: 620000, seller: "@mobilesng", trust: 84 },
  { id: "5", title: "Anker 737 Power Bank", price: 95000, seller: "@powerlab", trust: 81 },
  { id: "6", title: "iPad Air 11-inch", price: 720000, seller: "@tabletco", trust: 90 },
];

const SORTS = ["Newest", "Price: low to high", "Price: high to low", "Most trusted"];

export default function BrowseScreen() {
  const palette = usePalette();
  const { isConnected, address, open } = useWallet();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const cell = gridCell(layout);

  const [query, setQuery] = useState("");
  const [sort, setSort] = useState(SORTS[0]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);

  const products = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = PRODUCTS.filter(
      (p) => !q || p.title.toLowerCase().includes(q) || p.seller.toLowerCase().includes(q),
    );
    if (sort === "Price: low to high") list = [...list].sort((a, b) => a.price - b.price);
    if (sort === "Price: high to low") list = [...list].sort((a, b) => b.price - a.price);
    if (sort === "Most trusted") list = [...list].sort((a, b) => b.trust - a.trust);
    return list;
  }, [query, sort]);

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: 12 }}>
        <Text
          style={{
            fontSize: typeTokens.title.fontSize,
            lineHeight: typeTokens.title.lineHeight,
            fontWeight: "700",
            letterSpacing: typeTokens.title.letterSpacing,
            color: palette.ink,
          }}
        >
          Browse
        </Text>
        <Text style={{ marginTop: 4, fontSize: 13, color: palette.ink2 }}>
          Escrow-protected marketplace
        </Text>

        {/* Search */}
        <View className="flex-row items-center mt-5">
          <View
            style={{
              flex: 1,
              height: 48,
              borderRadius: 999,
              backgroundColor: palette.surface,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 16,
            }}
          >
            <MagnifyingGlass size={18} color={palette.ink3} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search products"
              placeholderTextColor={palette.ink3}
              style={{ flex: 1, marginLeft: 10, fontSize: 15, color: palette.ink }}
              returnKeyType="search"
            />
          </View>
          <PressableScale onPress={() => setFilterOpen(true)} haptic>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: palette.surface,
                alignItems: "center",
                justifyContent: "center",
                marginLeft: 10,
              }}
            >
              <SlidersHorizontal size={18} color={palette.ink2} />
            </View>
          </PressableScale>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingTop: 20,
          paddingBottom: 32,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
      >
        <Text style={{ fontSize: 11, color: palette.ink3, marginBottom: 12 }}>
          {products.length} items · {sort}
        </Text>

        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
          {products.map((product) => (
            <PressableScale
              key={product.id}
              onPress={() => setSelected(product)}
              haptic
              style={{ width: cell, marginBottom: 22 }}
            >
              <View>
                <ProductHero
                  title={product.title}
                  height={Math.round(cell * 1.02)}
                  radius={20}
                  iconSize={56}
                />
                <Text
                  style={{
                    marginTop: 10,
                    fontSize: 15,
                    lineHeight: 20,
                    fontWeight: "500",
                    color: palette.ink,
                  }}
                  numberOfLines={2}
                >
                  {product.title}
                </Text>
                <View style={{ marginTop: 6 }}>
                  <Money value={nairaToKobo(String(product.price))} size="label" weight="600" />
                </View>
                <View className="flex-row items-center mt-1">
                  <CheckCircle size={11} color={palette.healthy} weight="fill" />
                  <Text style={{ marginLeft: 4, fontSize: 11, color: palette.ink2 }}>
                    {product.seller}
                  </Text>
                </View>
              </View>
            </PressableScale>
          ))}
        </View>

        {products.length === 0 ? (
          <EmptyState
            icon={<MagnifyingGlass size={44} color={palette.ink3} weight="duotone" />}
            title={query ? `Nothing matches “${query}”` : "Nothing listed yet"}
            body={query ? "Try a shorter search." : "New escrow-protected listings land here."}
            action={query ? { label: "Clear search", onPress: () => setQuery("") } : undefined}
          />
        ) : null}
      </ScrollView>

      {/* Sort sheet */}
      <Sheet visible={filterOpen} onClose={() => setFilterOpen(false)} title="Sort">
        <View style={{ paddingBottom: 8 }}>
          {SORTS.map((option) => (
            <Pressable
              key={option}
              onPress={() => {
                setSort(option);
                setFilterOpen(false);
              }}
              style={{
                minHeight: 52,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                borderBottomWidth: 0.5,
                borderBottomColor: palette.hairline,
              }}
            >
              <Text
                style={{
                  fontSize: 15,
                  color: option === sort ? palette.ink : palette.ink2,
                  fontWeight: option === sort ? "600" : "400",
                }}
              >
                {option}
              </Text>
              {option === sort ? (
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: palette.accent,
                  }}
                />
              ) : null}
            </Pressable>
          ))}
        </View>
      </Sheet>

      {/* Product sheet */}
      <Sheet
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        dismissable
      >
        {selected ? (
          <View style={{ paddingBottom: Math.max(insets.bottom, 4) }}>
            <ProductHero title={selected.title} height={200} radius={20} iconSize={72} />
            <Text
              style={{
                marginTop: 16,
                fontSize: typeTokens.headline.fontSize,
                fontWeight: "600",
                color: palette.ink,
              }}
            >
              {selected.title}
            </Text>
            <View className="flex-row items-center mt-1">
              <CheckCircle size={12} color={palette.healthy} weight="fill" />
              <Text style={{ marginLeft: 5, fontSize: 13, color: palette.ink2 }}>
                {selected.seller} · trust {selected.trust}
              </Text>
            </View>
            <View className="mt-4">
              <Money value={nairaToKobo(String(selected.price))} size="title" />
            </View>

            <View className="mt-5 mb-6">
              <StatusDot color={palette.healthy} label="Protected by escrow until you approve" />
              <StatusDot
                color={palette.ink3}
                label="Funds held by the contract, not the seller"
                subtle
              />
            </View>

            <PressableScale
              onPress={() => {
                setSelected(null);
                if (!isConnected) open();
              }}
              haptic
            >
              <View
                style={{
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: palette.accent,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "600", color: palette.accentInk }}>
                  {isConnected ? "Start an escrow deal" : "Sign in to buy"}
                </Text>
              </View>
            </PressableScale>
            {isConnected && address ? (
              <Text
                style={{
                  marginTop: 8,
                  textAlign: "center",
                  fontSize: 11,
                  color: palette.ink3,
                }}
              >
                Buying as {shortAddress(address)}
              </Text>
            ) : null}

            <Pressable onPress={() => setSelected(null)} className="items-center mt-4">
              <View className="flex-row items-center">
                <Text style={{ fontSize: 13, color: palette.ink2 }}>Keep browsing</Text>
                <CaretRight size={12} color={palette.ink3} style={{ marginLeft: 3 }} />
              </View>
            </Pressable>
          </View>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

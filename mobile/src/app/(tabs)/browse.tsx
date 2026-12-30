import { useEffect, useMemo, useState } from "react";
import {
  Image,
  View,
  Text,
  ScrollView,
  TextInput,
  Pressable,
  RefreshControl,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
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
import { AuroraBackground } from "../../components/AuroraBackground";
import { GradientButton } from "../../components/GradientButton";
import { useWallet } from "../../lib/wallet";
import { fetchCatalog, fetchCategories, type CatalogProduct, type CatalogShop, type CatalogCategory } from "../../indexer";
import { StepsStrip } from "../../components/StepsStrip";
import { shortAddress } from "../../contracts";
import { type as typeTokens } from "../../lib/design-tokens";
import { usePalette } from "../../lib/theme";
import { gridCell, TAB_BAR_HEIGHT, useLayout } from "../../lib/layout";
import { EmptyState } from "../../components/ui/EmptyState";

type Product = CatalogProduct & { seller: string };

const SORTS = ["Newest", "Price: low to high", "Price: high to low", "A to Z"];

function ProductPhoto({
  uri,
  title,
  height,
  radius,
  iconSize,
}: {
  uri?: string;
  title: string;
  height: number;
  radius: number;
  iconSize: number;
}) {
  if (!uri) {
    return <ProductHero title={title} height={height} radius={radius} iconSize={iconSize} />;
  }
  return (
    <View
      style={{
        height,
        borderRadius: radius,
        overflow: "hidden",
        backgroundColor: "#EDEAE4",
      }}
    >
      <Image
        source={{ uri }}
        style={{ width: "100%", height: "100%" }}
        resizeMode="cover"
        accessibilityLabel={title}
      />
    </View>
  );
}

export default function BrowseScreen() {
  const palette = usePalette();
  const { isConnected, address, open } = useWallet();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const cell = gridCell(layout);

  const [catalog, setCatalog] = useState<{ products: CatalogProduct[]; shops: CatalogShop[] }>({
    products: [],
    shops: [],
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [categorySlug, setCategorySlug] = useState<string>("all");
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [sort, setSort] = useState(SORTS[0]);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);

  async function load(refresh = false) {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await fetchCatalog();
      setCatalog(data);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetchCatalog()
      .then((data) => {
        if (cancelled) return;
        setCatalog(data);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    fetchCategories()
      .then((cats) => {
        if (!cancelled) setCategories(cats);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const products = useMemo(() => {
    const shops = new Map(catalog.shops.map((s) => [s.id, s]));
    const q = query.trim().toLowerCase();
    let list: Product[] = catalog.products.map((p) => {
      const shop = p.shopId ? shops.get(p.shopId) : null;
      return {
        ...p,
        seller: shop?.ownerHandle ? `@${shop.ownerHandle}` : shop?.name ?? "BuyChat seller",
      };
    });
    if (categorySlug !== "all") {
      list = list.filter((p) => p.categorySlug === categorySlug);
    }
    if (q) {
      list = list.filter(
        (p) =>
          (p.title ?? "").toLowerCase().includes(q) ||
          p.seller.toLowerCase().includes(q) ||
          (p.description ?? "").toLowerCase().includes(q),
      );
    }
    if (sort === "Price: low to high") {
      list = [...list].sort((a, b) => Number(BigInt(a.priceKobo) - BigInt(b.priceKobo)));
    } else if (sort === "Price: high to low") {
      list = [...list].sort((a, b) => Number(BigInt(b.priceKobo) - BigInt(a.priceKobo)));
    } else if (sort === "A to Z") {
      list = [...list].sort((a, b) => (a.title ?? "").localeCompare(b.title ?? ""));
    }
    return list;
  }, [catalog, query, categorySlug, sort]);

  return (
    <SafeAreaView className="flex-1" style={{ backgroundColor: palette.canvas }} edges={["top"]}>
      <AuroraBackground />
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
          Real listings from BuyChat sellers
        </Text>

        <View style={{ marginTop: 12 }}>
          <StepsStrip />
        </View>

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
              placeholder="Search products or sellers"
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

        {categories.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginTop: 14 }}
            contentContainerStyle={{ gap: 8, paddingRight: 8 }}
          >
            <PressableScale onPress={() => setCategorySlug("all")} haptic>
              <View
                style={{
                  minHeight: 36,
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  backgroundColor: categorySlug === "all" ? palette.accent : palette.surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "600", color: categorySlug === "all" ? palette.accentInk : palette.ink2 }}>
                  All
                </Text>
              </View>
            </PressableScale>
            {categories.map((c) => (
              <PressableScale key={c.slug} onPress={() => setCategorySlug(c.slug)} haptic>
                <View
                  style={{
                    minHeight: 36,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    backgroundColor: categorySlug === c.slug ? palette.accent : palette.surface,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "600", color: categorySlug === c.slug ? palette.accentInk : palette.ink2 }}>
                    {c.name} ({c.count})
                  </Text>
                </View>
              </PressableScale>
            ))}
          </ScrollView>
        ) : null}
      </View>

      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: layout.gutter,
          paddingTop: 20,
          paddingBottom: TAB_BAR_HEIGHT + Math.max(insets.bottom, 0) + 24,
          width: "100%",
          maxWidth: layout.isTablet ? layout.contentWidth + layout.gutter * 2 : undefined,
          alignSelf: "center",
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={palette.accent} />
        }
      >
        <Text style={{ fontSize: 11, color: palette.ink3, marginBottom: 12 }}>
          {products.length} listing{products.length === 1 ? "" : "s"} · {sort}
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
                <ProductPhoto
                  uri={product.images?.[0]}
                  title={product.title ?? "Listing"}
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
                  {product.title ?? "Untitled listing"}
                </Text>
                <View style={{ marginTop: 6 }}>
                  <Money value={product.priceKobo} size="label" weight="600" />
                </View>
                <View className="flex-row items-center mt-1">
                  <CheckCircle size={11} color={palette.healthy} weight="fill" />
                  <Text style={{ marginLeft: 4, fontSize: 11, color: palette.ink2 }} numberOfLines={1}>
                    {product.seller}
                  </Text>
                </View>
                <PressableScale
                  onPress={() => setSelected(product)}
                  haptic
                  style={{ marginTop: 10 }}
                >
                  <View
                    style={{
                      minHeight: 44,
                      borderRadius: 12,
                      backgroundColor: palette.surface2,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette.ink }}>Review item</Text>
                  </View>
                </PressableScale>
              </View>
            </PressableScale>
          ))}
        </View>

        {!loading && products.length === 0 ? (
          <EmptyState
            icon={<MagnifyingGlass size={44} color={palette.ink3} weight="duotone" />}
            title={query ? `Nothing matches “${query}”` : failed ? "Listings are offline" : "Nothing listed yet"}
            body={
              query
                ? "Try a shorter search."
                : failed
                  ? "The catalog service is down. Pull to try again."
                  : "New listings land here as sellers publish them."
            }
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

      {/* Step 2: Check the details */}
      <Sheet
        visible={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Step 2: Check the details"
        subtitle={selected ? `Step 1 picked · ${selected.seller}` : undefined}
        dismissable
      >
        {selected ? (
          <View style={{ paddingBottom: Math.max(insets.bottom, 4) }}>
            <ProductPhoto
              uri={selected.images?.[0]}
              title={selected.title ?? "Listing"}
              height={200}
              radius={20}
              iconSize={72}
            />
            <Text
              style={{
                marginTop: 16,
                fontSize: typeTokens.headline.fontSize,
                fontWeight: "600",
                color: palette.ink,
              }}
            >
              {selected.title ?? "Untitled listing"}
            </Text>
            <View className="flex-row items-center mt-1">
              <CheckCircle size={12} color={palette.healthy} weight="fill" />
              <Text style={{ marginLeft: 5, fontSize: 13, color: palette.ink2 }}>
                {selected.seller}
                {selected.state ? ` · ${selected.state}` : ""}
              </Text>
            </View>
            {selected.description ? (
              <ScrollView style={{ marginTop: 10, maxHeight: 96, borderRadius: 12, backgroundColor: palette.surface2, padding: 12 }} showsVerticalScrollIndicator={false}>
                <Text style={{ fontSize: 13, lineHeight: 19, color: palette.ink2 }}>
                  {selected.description}
                </Text>
              </ScrollView>
            ) : null}
            <View className="mt-4">
              <Money value={selected.priceKobo} size="title" />
              <Text style={{ marginTop: 6, fontSize: 13, color: palette.ink2 }}>
                Seller: <Text style={{ fontWeight: "600", color: palette.ink }}>{selected.seller}</Text>
              </Text>
              <Text style={{ marginTop: 6, fontSize: 13, color: palette.ink2 }}>
                Your money is held safely until you confirm you got the item. Nothing moves yet.
              </Text>
            </View>

            <View className="mt-5 mb-6">
              <StatusDot color={palette.healthy} label="Money held safely until you confirm" />
              <StatusDot
                color={palette.ink3}
                label="The app holds the money, not the seller"
                subtle
              />
            </View>

            <GradientButton
              label={isConnected ? "Step 3: Sign to confirm" : "Sign in to buy"}
              height={56}
              onPress={() => {
                setSelected(null);
                if (!isConnected) {
                  open();
                } else {
                  router.push({
                    pathname: "/deal/new",
                    params: {
                      seller: selected.seller,
                      title: selected.title ?? "",
                      amount: String(Number(BigInt(selected.priceKobo)) / 100),
                    },
                  });
                }
              }}
            />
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

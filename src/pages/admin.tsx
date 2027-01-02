import React, { useEffect, useState } from "react";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  Container,
  Dialog,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tab,
  Tabs,
  TextField,
  Toolbar,
  Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import { api, json, money } from "../lib/api";
import { CategoryAdmin, type Category } from "./categories";
import { ImageUpload } from "../components/image-upload";


type Variant = { size: string; stock: number | null };

type Product = {
  _id: string;
  name: string;
  category: string;
  description: string;
  highlights?: string[];
  washCare?: string;
  additionalInfo?: string;
  productCode?: string;
  pricePaise: number;
  images: string[];
  variants: Variant[];
  active: boolean;
  version?: number;
};

type Config = { demo: boolean; whatsapp: string; shippingPaise: number };

type Order = {
  _id: string;
  orderNumber?: number;
  status: string;
  version: number;
  subtotalPaise?: number;
  shippingPaise?: number;
  totalPaise: number;
  tracking?: string;
  courierName?: string;
  trackingId?: string;
  createdAt: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    state: string;
    pin: string;
    notes: string;
  };
  lines: {
    productId?: string;
    productCode?: string;
    name: string;
    size: string;
    quantity: number;
    unitPricePaise: number;
    image?: string;
  }[];
};

const label = (s: string) =>
  (
    ({
      pending_payment: "Awaiting payment",
      confirmed: "Confirmed (payment received)",
      shipped: "Shipped",
      completed: "Delivered",
      cancelled: "Cancelled",
    }) as Record<string, string>
  )[s] || s;
const nextStatuses: Record<string, string[]> = {
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["completed"],
  completed: [],
  cancelled: [],
};

export default function Admin({
  config,
  route,
  onChange,
}: {
  config: Config;
  route: string;
  onChange: () => void;
}) {
  const [logged, setLogged] = useState(false),
    [checking, setChecking] = useState(true),
    [products, setProducts] = useState<Product[]>([]),
    [prodNextCursor, setProdNextCursor] = useState<string | null>(null),
    [prodHasMore, setProdHasMore] = useState(false),
    [prodCursorStack, setProdCursorStack] = useState<(string | undefined)[]>(
      [],
    ),
    [prodCurrentCursor, setProdCurrentCursor] = useState<string | undefined>(
      undefined,
    ),
    [loadingProds, setLoadingProds] = useState(false),
    [categories, setCategories] = useState<Category[]>([]),
    [orders, setOrders] = useState<Order[]>([]),
    [nextCursor, setNextCursor] = useState<string | null>(null),
    [hasMore, setHasMore] = useState(false),
    [cursorStack, setCursorStack] = useState<(string | undefined)[]>([]),
    [currentCursor, setCurrentCursor] = useState<string | undefined>(undefined),
    [loadingOrders, setLoadingOrders] = useState(false),
    [editing, setEditing] = useState<Product | null>(null),
    [newProduct, setNewProduct] = useState(false),
    [message, setMessage] = useState(""),
    [orderStatus, setOrderStatus] = useState("all");
  const tab =
    route === "/admin/categories"
      ? "categories"
      : route === "/admin/products"
        ? "products"
        : "orders";
  useEffect(() => {
    setEditing(null);
    setNewProduct(false);
  }, [tab]);
  const ordersUrl = (statusFilter: string, cursor?: string) =>
    "/admin/orders?limit=20" +
    (statusFilter !== "all"
      ? "&status=" + encodeURIComponent(statusFilter)
      : "") +
    (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
  const prodsUrl = (cursor?: string) =>
    "/admin/products?limit=20" +
    (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
  const reload = (
    statusFilter = orderStatus,
    cursor = currentCursor,
    pCursor = prodCurrentCursor,
  ) => {
    setLoadingOrders(true);
    setLoadingProds(true);
    return Promise.all([
      api<{ products: Product[]; nextCursor: string | null; hasMore: boolean }>(
        prodsUrl(pCursor),
      ),
      api<{ orders: Order[]; nextCursor: string | null; hasMore: boolean }>(
        ordersUrl(statusFilter, cursor),
      ),
      api<Category[]>("/admin/categories"),
    ])
      .then(([p, o, c]) => {
        setProducts(p.products);
        setProdNextCursor(p.nextCursor);
        setProdHasMore(p.hasMore);
        setOrders(o.orders);
        setNextCursor(o.nextCursor);
        setHasMore(o.hasMore);
        setCategories(c);
        setMessage("");
      })
      .catch((e) => setMessage(e.message))
      .finally(() => {
        setLoadingOrders(false);
        setLoadingProds(false);
      });
  };
  const goNext = () => {
    if (!hasMore || !nextCursor || loadingOrders) return;
    setCursorStack((s) => [...s, currentCursor]);
    setCurrentCursor(nextCursor);
    void reload(orderStatus, nextCursor, prodCurrentCursor);
  };
  const goPrev = () => {
    if (!cursorStack.length || loadingOrders) return;
    const prev = cursorStack[cursorStack.length - 1];
    setCursorStack((s) => s.slice(0, -1));
    setCurrentCursor(prev);
    void reload(orderStatus, prev, prodCurrentCursor);
  };
  const goProdNext = () => {
    if (!prodHasMore || !prodNextCursor || loadingProds) return;
    setProdCursorStack((s) => [...s, prodCurrentCursor]);
    setProdCurrentCursor(prodNextCursor);
    void reload(orderStatus, currentCursor, prodNextCursor);
  };
  const goProdPrev = () => {
    if (!prodCursorStack.length || loadingProds) return;
    const prev = prodCursorStack[prodCursorStack.length - 1];
    setProdCursorStack((s) => s.slice(0, -1));
    setProdCurrentCursor(prev);
    void reload(orderStatus, currentCursor, prev);
  };
  useEffect(() => {
    api("/admin/session")
      .then(() => setLogged(true))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    if (logged) {
      setCursorStack([]);
      setCurrentCursor(undefined);
      void reload(orderStatus, undefined);
    }
  }, [logged, orderStatus]);
  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await api(
        "/admin/login",
        json("POST", Object.fromEntries(new FormData(e.currentTarget))),
      );
      setLogged(true);
      setMessage("");
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  async function logout() {
    try {
      await api("/admin/logout", json("POST", {}));
      setLogged(false);
      setProducts([]);
      setOrders([]);
      setCategories([]);
    } catch (e) {
      setMessage((e as Error).message);
    }
  }
  if (checking)
    return (
      <Container maxWidth="sm" sx={{ py: 8, textAlign: "center" }}>
        <Typography color="text.secondary">Checking session…</Typography>
      </Container>
    );
  if (!logged)
    return (
      <Container maxWidth="xs" sx={{ py: 8 }}>
        <Paper variant="outlined" sx={{ p: 4 }}>
          <Box
            component="img"
            src="/images/logo.png"
            alt="Riwayat"
            sx={{ width: 200, mx: "auto", mb: 3, display: "block" }}
          />
          <Typography variant="h5" sx={{ textAlign: "center", mb: 3 }}>
            Store administration
          </Typography>
          <Stack component="form" spacing={2} onSubmit={login}>
            <TextField
              label="Email"
              required
              type="email"
              autoComplete="username"
              name="email"
            />
            <TextField
              label="Password"
              required
              type="password"
              autoComplete="current-password"
              name="password"
            />
            {message && <Alert severity="error">{message}</Alert>}
            <Button variant="contained" type="submit">
              Sign in
            </Button>
          </Stack>
          <Button variant="text" href="#/" sx={{ mt: 2 }}>
            ← Back to storefront
          </Button>
        </Paper>
      </Container>
    );
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "background.default" }}>
      <AppBar
        position="static"
        color="inherit"
        elevation={0}
        sx={{
          borderBottom: 1,
          borderColor: "divider",
          bgcolor: "background.default",
        }}
      >
        <Toolbar sx={{ justifyContent: "space-between" }}>
          <Box component="a" href="#/">
            <Box
              component="img"
              src="/images/logo.png"
              alt="Riwayat"
              sx={{ width: 150 }}
            />
          </Box>
          <Typography sx={{ fontWeight: 600 }}>Store administration</Typography>
          <Button variant="outlined" size="small" onClick={logout}>
            Sign out
          </Button>
        </Toolbar>
      </AppBar>
      {config.demo && (
        <Alert severity="info">
          LOCAL DEMO · Data resets when the server restarts.
        </Alert>
      )}
      <Box
        sx={{
          borderBottom: 1,
          borderColor: "divider",
          px: 3,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 1,
        }}
      >
        <Tabs
          value={tab}
          onChange={(_, v) => {
            location.hash = v === "orders" ? "/admin" : "/admin/" + v;
          }}
        >
          <Tab value="orders" label={"Orders (" + orders.length + ")"} />
          <Tab value="products" label={"Products (" + products.length + ")"} />
          <Tab
            value="categories"
            label={"Categories (" + categories.length + ")"}
          />
        </Tabs>
        <Button size="small" variant="outlined" onClick={() => void reload()}>
          Refresh
        </Button>
      </Box>
      {message && <Alert severity="error">{message}</Alert>}
      {tab === "categories" ? (
        <CategoryAdmin
          categories={categories}
          products={products}
          onChange={() => {
            void reload();
            onChange();
          }}
        />
      ) : tab === "products" ? (
        <Container maxWidth="lg" sx={{ py: 4 }}>
          <Stack
            direction="row"
            spacing={2}
            sx={{
              justifyContent: "space-between",
              alignItems: "center",
              mb: 3,
            }}
          >
            <Typography variant="h4">Products &amp; inventory</Typography>
            <Button
              variant="contained"
              disabled={!categories.length}
              onClick={() => {
                setNewProduct(true);
                setEditing(null);
              }}
            >
              + Add product
            </Button>
          </Stack>
          {newProduct && (
            <ProductForm
              key="new"
              product={null}
              categories={categories}
              onClose={() => setNewProduct(false)}
              onSaved={() => {
                setNewProduct(false);
                void reload();
                onChange();
              }}
            />
          )}
          <Stack spacing={2}>
            {products.map((p) =>
              editing?._id === p._id ? (
                <ProductForm
                  key={p._id}
                  product={editing}
                  categories={categories}
                  onClose={() => setEditing(null)}
                  onSaved={() => {
                    setEditing(null);
                    void reload();
                    onChange();
                  }}
                />
              ) : (
                <Card key={p._id} sx={{ p: 2 }}>
                  <Stack
                    direction="row"
                    spacing={2}
                    sx={{ alignItems: "center" }}
                  >
                    <Box
                      component="img"
                      src={p.images[0]}
                      alt={p.name}
                      sx={{
                        width: 75,
                        height: 95,
                        objectFit: "cover",
                        flexShrink: 0,
                      }}
                    />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="h6">{p.name}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {money(p.pricePaise)} ·{" "}
                        {p.active &&
                        categories.find((c) => c._id === p.category)?.active
                          ? "Visible"
                          : "Hidden"}{" "}
                        ·{" "}
                        {categories.find((c) => c._id === p.category)?.name ||
                          "Unassigned"}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {[...p.variants]
                          .sort((a, b) => Number(a.size) - Number(b.size))
                          .map(
                            (v) =>
                              v.size +
                              ": " +
                              (v.stock === null
                                ? "Unlimited"
                                : v.stock === 0
                                  ? "Out of stock"
                                  : v.stock),
                          )
                          .join(" · ")}
                      </Typography>
                    </Box>
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() => {
                        setEditing(p);
                        setNewProduct(false);
                      }}
                    >
                      Edit
                    </Button>
                  </Stack>
                </Card>
              ),
            )}
          </Stack>
          {!products.length && (
            <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }}>
              <Typography color="text.secondary">
                {categories.length ? (
                  "Add your first real product."
                ) : (
                  <>
                    Create a <a href="#/admin/categories">category</a> before
                    adding a product.
                  </>
                )}
              </Typography>
            </Paper>
          )}
          {(prodCursorStack.length > 0 || prodHasMore) && (
            <Stack
              direction="row"
              spacing={2}
              sx={{ justifyContent: "center", alignItems: "center", mt: 3 }}
            >
              <Button
                variant="outlined"
                size="small"
                disabled={!prodCursorStack.length || loadingProds}
                onClick={goProdPrev}
              >
                ← Previous
              </Button>
              <Typography variant="body2">
                Page {prodCursorStack.length + 1}
              </Typography>
              <Button
                variant="outlined"
                size="small"
                disabled={!prodHasMore || !prodNextCursor || loadingProds}
                onClick={goProdNext}
              >
                Next →
              </Button>
            </Stack>
          )}
        </Container>
      ) : (
        <Container maxWidth="lg" sx={{ py: 4 }}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            sx={{
              justifyContent: "space-between",
              alignItems: { sm: "center" },
              mb: 2,
            }}
          >
            <Typography variant="h4">Orders</Typography>
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>Filter by status</InputLabel>
              <Select
                label="Filter by status"
                value={orderStatus}
                onChange={(e) => setOrderStatus(e.target.value)}
              >
                <MenuItem value="all">All statuses</MenuItem>
                {Object.keys(nextStatuses).map((s) => (
                  <MenuItem key={s} value={s}>
                    {label(s)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Confirm availability, update inventory manually and verify that
            payment has been received before marking confirmed. Enter the
            courier name and tracking ID when shipping. Orders do not reserve
            stock.
          </Typography>
          {!orders.length && (
            <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }}>
              <Typography color="text.secondary">No orders yet.</Typography>
            </Paper>
          )}
          <Stack spacing={2}>
            {orders.map((o) => (
              <OrderCard key={o._id + o.version} order={o} reload={reload} />
            ))}
          </Stack>
          {(cursorStack.length > 0 || hasMore) && (
            <Stack
              direction="row"
              spacing={2}
              sx={{ justifyContent: "center", alignItems: "center", mt: 3 }}
            >
              <Button
                variant="outlined"
                size="small"
                disabled={!cursorStack.length || loadingOrders}
                onClick={goPrev}
              >
                ← Previous
              </Button>
              <Typography variant="body2">
                Page {cursorStack.length + 1}
              </Typography>
              <Button
                variant="outlined"
                size="small"
                disabled={!hasMore || !nextCursor || loadingOrders}
                onClick={goNext}
              >
                Next →
              </Button>
            </Stack>
          )}
        </Container>
      )}
    </Box>
  );
}

function ProductForm({
  product: p,
  categories,
  onSaved,
  onClose,
}: {
  product: Product | null;
  categories: Category[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [images, setImages] = useState(p?.images || []),
    [variants, setVariants] = useState<Variant[]>(
      p?.variants
        .map((v) => ({ ...v }))
        .sort((a, b) => Number(a.size) - Number(b.size)) || [
        { size: "38", stock: null },
        { size: "40", stock: null },
        { size: "42", stock: null },
      ],
    ),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [imageBlocked, setImageBlocked] = useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (imageBlocked || busy) return;
    setBusy(true);
    setError("");
    const d = new FormData(e.currentTarget);
    const highlights = String(d.get("highlights") || "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const value = {
      name: d.get("name"),
      category: d.get("category"),
      description: d.get("description"),
      highlights,
      washCare: String(d.get("washCare") || ""),
      additionalInfo: String(d.get("additionalInfo") || ""),
      productCode: String(d.get("productCode") || ""),
      pricePaise: Math.round(Number(d.get("price")) * 100),
      active: d.get("active") === "on",
      images,
      variants,
      version: p?.version,
    };
    try {
      await api(
        p ? "/admin/products/" + p._id : "/admin/products",
        json(p ? "PUT" : "POST", value),
      );
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Paper
      variant="outlined"
      component="form"
      onSubmit={save}
      sx={{ p: 3, mb: 3 }}
    >
      <Stack spacing={2}>
        <Typography variant="h5">
          {p ? "Edit product" : "New product"}
        </Typography>
        <TextField label="Name" name="name" required defaultValue={p?.name} />
        <TextField
          label="Product code (optional)"
          name="productCode"
          slotProps={{ htmlInput: { maxLength: 60 } }}
          defaultValue={p?.productCode || ""}
          placeholder="e.g. 6029"
        />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <FormControl fullWidth required>
            <InputLabel>Collection</InputLabel>
            <Select
              label="Collection"
              name="category"
              defaultValue={p?.category || ""}
            >
              {categories.map((c) => (
                <MenuItem key={c._id} value={c._id}>
                  {c.name}
                  {!c.active ? " (inactive)" : ""}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            label="Price (₹)"
            name="price"
            type="number"
            fullWidth
            slotProps={{ htmlInput: { min: 1, step: "0.01" } }}
            required
            defaultValue={p ? p.pricePaise / 100 : ""}
          />
        </Stack>
        <TextField
          label="Description"
          name="description"
          multiline
          rows={3}
          required
          defaultValue={p?.description}
        />
        <TextField
          label="Product highlights (one per line, optional)"
          name="highlights"
          multiline
          rows={4}
          defaultValue={p?.highlights?.join("\n") || ""}
          placeholder="Designer open-front Jodhpuri styling&#10;Intricate embroidered detailing"
        />
        <TextField
          label="Wash & care (optional)"
          name="washCare"
          slotProps={{ htmlInput: { maxLength: 300 } }}
          defaultValue={p?.washCare || ""}
          placeholder="Dry clean only."
        />
        <TextField
          label="Additional information (optional)"
          name="additionalInfo"
          multiline
          rows={2}
          slotProps={{ htmlInput: { maxLength: 500 } }}
          defaultValue={p?.additionalInfo || ""}
          placeholder="Actual product colour may vary slightly due to lighting and screen settings."
        />
        <ImageUpload
          label="Actual product photographs"
          multiple
          folder="products"
          capacity={8 - images.length}
          disabled={busy}
          onUploaded={(url) => setImages((old) => [...old, url])}
          onBlocked={setImageBlocked}
        />
        {!!images.length && (
          <Stack
            direction="row"
            spacing={1.5}
            useFlexGap
            sx={{ flexWrap: "wrap" }}
          >
            {images.map((im, i) => (
              <Stack
                key={im + "-" + i}
                spacing={0.5}
                sx={{ alignItems: "center" }}
              >
                <Box
                  component="img"
                  src={im}
                  alt={"Product photo " + (i + 1)}
                  sx={{
                    width: 72,
                    height: 92,
                    objectFit: "cover",
                    border: i === 0 ? "2px solid" : "1px solid",
                    borderColor: i === 0 ? "primary.main" : "divider",
                  }}
                />
                {i === 0 ? (
                  <Chip
                    label="Thumbnail"
                    size="small"
                    color="primary"
                    variant="outlined"
                    sx={{ height: 22, fontSize: "0.7rem" }}
                  />
                ) : (
                  <Button
                    size="small"
                    type="button"
                    sx={{ minWidth: 0, px: 0.75, fontSize: "0.7rem" }}
                    onClick={() =>
                      setImages((old) => [
                        old[i],
                        ...old.filter((_, n) => n !== i),
                      ])
                    }
                  >
                    Set thumbnail
                  </Button>
                )}
                {images.length > 1 && (
                  <Stack direction="row" spacing={0.75}>
                    <Button
                      size="small"
                      variant="outlined"
                      color="inherit"
                      type="button"
                      disabled={i === 0}
                      sx={{
                        minWidth: 32,
                        px: 0.75,
                        py: 0.25,
                        fontSize: "0.95rem",
                        fontWeight: 700,
                        lineHeight: 1.2,
                      }}
                      onClick={() =>
                        setImages((old) => {
                          const next = [...old];
                          [next[i - 1], next[i]] = [next[i], next[i - 1]];
                          return next;
                        })
                      }
                    >
                      ←
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      color="inherit"
                      type="button"
                      disabled={i === images.length - 1}
                      sx={{
                        minWidth: 32,
                        px: 0.75,
                        py: 0.25,
                        fontSize: "0.95rem",
                        fontWeight: 700,
                        lineHeight: 1.2,
                      }}
                      onClick={() =>
                        setImages((old) => {
                          const next = [...old];
                          [next[i], next[i + 1]] = [next[i + 1], next[i]];
                          return next;
                        })
                      }
                    >
                      →
                    </Button>
                  </Stack>
                )}
                <Button
                  size="small"
                  color="inherit"
                  type="button"
                  onClick={() =>
                    setImages((old) => old.filter((_, n) => n !== i))
                  }
                >
                  Remove
                </Button>
              </Stack>
            ))}
          </Stack>
        )}
        <Typography variant="h6">Sizes and stock</Typography>
        {variants.map((v, i) => (
          <Stack
            key={i}
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            sx={{ alignItems: { sm: "center" } }}
          >
            <FormControl size="small" sx={{ minWidth: 110 }} required>
              <InputLabel>Size</InputLabel>
              <Select
                label="Size"
                value={v.size}
                onChange={(e) => {
                  const next = e.target.value;
                  setVariants((old) =>
                    old
                      .map((item, n) =>
                        n === i ? { ...item, size: next } : item,
                      )
                      .sort((a, b) => Number(a.size) - Number(b.size)),
                  );
                }}
              >
                {["34", "36", "38", "40", "42", "44"].map((s) => (
                  <MenuItem
                    key={s}
                    value={s}
                    disabled={
                      s !== v.size && variants.some((item) => item.size === s)
                    }
                  >
                    {s}
                  </MenuItem>
                ))}
                {v.size &&
                  !["34", "36", "38", "40", "42", "44"].includes(v.size) && (
                    <MenuItem value={v.size}>{v.size}</MenuItem>
                  )}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <InputLabel>Stock status</InputLabel>
              <Select
                label="Stock status"
                value={
                  v.stock === null
                    ? "unlimited"
                    : v.stock === 0
                      ? "out"
                      : "limited"
                }
                onChange={(e) => {
                  const mode = e.target.value;
                  setVariants((old) =>
                    old.map((v, n) =>
                      n === i
                        ? {
                            ...v,
                            stock:
                              mode === "unlimited"
                                ? null
                                : mode === "out"
                                  ? 0
                                  : v.stock && v.stock > 0
                                    ? v.stock
                                    : 1,
                          }
                        : v,
                    ),
                  );
                }}
              >
                <MenuItem value="unlimited">Unlimited stock</MenuItem>
                <MenuItem value="out">Out of stock</MenuItem>
                <MenuItem value="limited">Set quantity</MenuItem>
              </Select>
            </FormControl>
            {v.stock !== null && v.stock > 0 && (
              <TextField
                size="small"
                label="Stock"
                type="number"
                slotProps={{ htmlInput: { min: 0, max: 10000 } }}
                value={v.stock}
                required
                onChange={(e) =>
                  setVariants((old) =>
                    old.map((v, n) =>
                      n === i ? { ...v, stock: Number(e.target.value) } : v,
                    ),
                  )
                }
                sx={{ width: 120 }}
              />
            )}
            <Button
              size="small"
              color="error"
              type="button"
              disabled={variants.length === 1}
              onClick={() =>
                setVariants((old) => old.filter((_, n) => n !== i))
              }
            >
              Remove
            </Button>
          </Stack>
        ))}
        <Box>
          <Button
            size="small"
            variant="outlined"
            type="button"
            disabled={
              !["34", "36", "38", "40", "42", "44"].some(
                (s) => !variants.some((v) => v.size === s),
              )
            }
            onClick={() => {
              const next = ["34", "36", "38", "40", "42", "44"].find(
                (s) => !variants.some((v) => v.size === s),
              );
              if (next)
                setVariants((old) =>
                  [...old, { size: next, stock: null }].sort(
                    (a, b) => Number(a.size) - Number(b.size),
                  ),
                );
            }}
          >
            + Add size
          </Button>
        </Box>
        <FormControlLabel
          control={
            <Checkbox name="active" defaultChecked={p?.active ?? false} />
          }
          label="Visible on storefront"
        />
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1.5}>
          <Button
            variant="contained"
            type="submit"
            disabled={
              busy || imageBlocked || !images.length || !categories.length
            }
          >
            Save product
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            type="button"
            onClick={onClose}
          >
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

function OrderCard({
  order: o,
  reload,
}: {
  order: Order;
  reload: () => Promise<void>;
}) {
  const [status, setStatus] = useState(o.status),
    [courierName, setCourierName] = useState(o.courierName || ""),
    [trackingId, setTrackingId] = useState(o.trackingId || ""),
    [verified, setVerified] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [previewImage, setPreviewImage] = useState<{
      src: string;
      name: string;
    } | null>(null);
  const confirming = o.status === "pending_payment" && status === "confirmed";
  const shipping = o.status !== "shipped" && status === "shipped";
  const showShipping = status === "shipped" || status === "completed";
  const shippingChanged =
    courierName !== (o.courierName || "") ||
    trackingId !== (o.trackingId || "");
  const sendShipping = showShipping && (shipping || shippingChanged);
  const invalidShipping =
    sendShipping && (!courierName.trim() || !trackingId.trim());
  async function save() {
    if (invalidShipping || (confirming && !verified)) return;
    setBusy(true);
    setError("");
    try {
      await api(
        "/admin/orders/" + o._id,
        json("PATCH", {
          version: o.version,
          status,
          paymentVerified: verified,
          ...(sendShipping
            ? { courierName: courierName.trim(), trackingId: trackingId.trim() }
            : {}),
        }),
      );
      await reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Accordion variant="outlined">
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "center",
            width: "100%",
            pr: 1,
            gap: 2,
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              {o.customer.name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {o.orderNumber ? "#" + o.orderNumber + " · " : ""}
              {new Date(o.createdAt).toLocaleString("en-IN")} ·{" "}
              {o.lines.reduce((s, l) => s + l.quantity, 0)} item(s) ·{" "}
              {money(o.totalPaise)}
            </Typography>
          </Box>
          <Chip label={label(o.status)} size="small" />
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            alignItems: "center",
            mb: 1.5,
            flexWrap: "wrap",
            gap: 1,
          }}
        >
          <Typography variant="caption" color="text.secondary">
            Order ID: {o._id}
          </Typography>
          <Button
            variant="outlined"
            color="success"
            size="small"
            startIcon={<WhatsAppIcon />}
            target="_blank"
            rel="noreferrer"
            href={
              "https://wa.me/91" +
              o.customer.phone +
              "?text=" +
              encodeURIComponent(
                "Hi " +
                  o.customer.name +
                  ", regarding your Riwayat order " +
                  (o.orderNumber ? "#" + o.orderNumber : o._id) +
                  ".",
              )
            }
          >
            Contact customer on WhatsApp
          </Button>
        </Stack>
        <Paper variant="outlined" sx={{ p: 2, mb: 2, bgcolor: "#faf6ee" }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
            Customer &amp; Shipping Address
          </Typography>
          <Typography variant="body2">
            {o.customer.name} · {o.customer.phone} · {o.customer.email}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {o.customer.address}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {o.customer.city}, {o.customer.state} — {o.customer.pin}
          </Typography>
          {o.customer.notes && (
            <Typography variant="body2" sx={{ mt: 0.5 }}>
              <strong>Notes:</strong> {o.customer.notes}
            </Typography>
          )}
        </Paper>
        <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
          Order Items
        </Typography>
        <Stack divider={<Divider />} spacing={1} sx={{ mb: 1.5 }}>
          {o.lines.map((l, i) => (
            <Stack
              key={i}
              direction="row"
              spacing={1.5}
              sx={{ alignItems: "center" }}
            >
              {l.image && (
                <Box
                  component="img"
                  src={l.image}
                  alt={l.name}
                  onClick={() =>
                    setPreviewImage({ src: l.image!, name: l.name })
                  }
                  sx={{
                    width: 48,
                    height: 62,
                    objectFit: "cover",
                    flexShrink: 0,
                    cursor: "pointer",
                    "&:hover": { opacity: 0.85 },
                  }}
                />
              )}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {l.name}
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ display: "block" }}
                >
                  Size {l.size} · Qty {l.quantity} × {money(l.unitPricePaise)}
                </Typography>
                {(l.productId || l.productCode) && (
                  <Typography variant="caption" color="text.secondary">
                    {l.productId ? "ID: " + l.productId : ""}
                    {l.productId && l.productCode ? " · " : ""}
                    {l.productCode ? "Code: " + l.productCode : ""}
                  </Typography>
                )}
              </Box>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {money(l.unitPricePaise * l.quantity)}
              </Typography>
            </Stack>
          ))}
        </Stack>
        <Divider sx={{ my: 1.5 }} />
        <Stack spacing={0.5} sx={{ mb: 1.5 }}>
          {o.subtotalPaise !== undefined && (
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
              <Typography variant="body2" color="text.secondary">
                Subtotal
              </Typography>
              <Typography variant="body2">{money(o.subtotalPaise)}</Typography>
            </Stack>
          )}
          {o.shippingPaise !== undefined && (
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
              <Typography variant="body2" color="text.secondary">
                Shipping
              </Typography>
              <Typography variant="body2">
                {o.shippingPaise ? money(o.shippingPaise) : "Free"}
              </Typography>
            </Stack>
          )}
          <Stack direction="row" sx={{ justifyContent: "space-between" }}>
            <Typography sx={{ fontWeight: 600 }}>Total</Typography>
            <Typography sx={{ fontWeight: 600 }}>
              {money(o.totalPaise)}
            </Typography>
          </Stack>
        </Stack>
        <Stack spacing={2}>
          <FormControl size="small" sx={{ maxWidth: 260 }}>
            <InputLabel>Status</InputLabel>
            <Select
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {[o.status, ...nextStatuses[o.status]].map((s) => (
                <MenuItem value={s} key={s}>
                  {label(s)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {confirming && (
            <FormControlLabel
              control={
                <Checkbox
                  checked={verified}
                  onChange={(e) => setVerified(e.target.checked)}
                />
              }
              label="I have received and verified payment and adjusted inventory."
            />
          )}
          {showShipping && (
            <Stack spacing={1}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  size="small"
                  label="Courier name"
                  fullWidth
                  value={courierName}
                  slotProps={{ htmlInput: { maxLength: 100 } }}
                  required={sendShipping}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="e.g. Blue Dart"
                />
                <TextField
                  size="small"
                  label="Tracking ID"
                  fullWidth
                  value={trackingId}
                  slotProps={{ htmlInput: { maxLength: 250 } }}
                  required={sendShipping}
                  onChange={(e) => setTrackingId(e.target.value)}
                  placeholder="Enter tracking or AWB number"
                />
              </Stack>
              {shipping && (
                <Typography variant="caption" color="text.secondary">
                  Both fields are required to mark this order as shipped.
                </Typography>
              )}
            </Stack>
          )}
          {o.tracking && !o.courierName && !o.trackingId && (
            <Typography variant="caption" color="text.secondary">
              Previous courier / tracking: {o.tracking}
            </Typography>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Box>
            <Button
              variant="contained"
              disabled={busy || (confirming && !verified) || invalidShipping}
              onClick={save}
            >
              {busy
                ? "Saving…"
                : shipping
                  ? "Mark as shipped"
                  : confirming
                    ? "Confirm payment"
                    : o.status === "shipped" && status === "completed"
                      ? "Mark delivered"
                      : "Save update"}
            </Button>
          </Box>
        </Stack>
        <Dialog
          open={!!previewImage}
          onClose={() => setPreviewImage(null)}
          maxWidth="sm"
          fullWidth
        >
          {previewImage && (
            <Box sx={{ p: 2, textAlign: "center" }}>
              <Box
                component="img"
                src={previewImage.src}
                alt={previewImage.name}
                sx={{
                  maxWidth: "100%",
                  maxHeight: "75vh",
                  objectFit: "contain",
                  mx: "auto",
                  display: "block",
                }}
              />
              <Typography variant="subtitle2" sx={{ mt: 1.5, mb: 1 }}>
                {previewImage.name}
              </Typography>
              <Button
                size="small"
                variant="outlined"
                onClick={() => setPreviewImage(null)}
              >
                Close
              </Button>
            </Box>
          )}
        </Dialog>
      </AccordionDetails>
    </Accordion>
  );
}

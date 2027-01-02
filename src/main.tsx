import React, { Suspense, lazy, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  AppBar,
  Badge,
  Box,
  Button,
  Card,
  CardContent,
  CardMedia,
  Chip,
  Container,
  CssBaseline,
  Divider,
  Drawer,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  TextField,
  ThemeProvider,
  Toolbar,
  Typography,
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";
import ShoppingBagOutlinedIcon from "@mui/icons-material/ShoppingBagOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import InstagramIcon from "@mui/icons-material/Instagram";
import YouTubeIcon from "@mui/icons-material/YouTube";
import WhatsAppIcon from "@mui/icons-material/WhatsApp";
import { theme } from "./lib/theme";
import { api, json, money, ApiError } from "./lib/api";
import {
  Account,
  MyOrders,
  type Customer,
  type SavedAddress,
} from "./pages/customer";
import { type Category } from "./pages/categories";
import {
  indianStates,
  indianUnionTerritories,
} from "../server/lib/india-regions.js";

const Admin = lazy(() => import("./pages/admin"));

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

type Config = {
  demo: boolean;
  whatsapp: string;
  shippingPaise: number;
  googleClientId?: string;
};

type BagItem = { productId: string; size: string; quantity: number };

type Order = {
  _id: string;
  orderNumber?: number;
  status: string;
  version: number;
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
    name: string;
    size: string;
    quantity: number;
    unitPricePaise: number;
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

function readBag(): BagItem[] {
  try {
    const b = JSON.parse(localStorage.getItem("riwayat-bag") || "[]");
    return Array.isArray(b)
      ? b.filter(
          (x) =>
            typeof x.productId === "string" &&
            typeof x.size === "string" &&
            Number.isInteger(x.quantity) &&
            x.quantity > 0 &&
            x.quantity <= 3,
        )
      : [];
  } catch {
    return [];
  }
}

function useRoute() {
  const [route, setRoute] = useState(location.hash.slice(1) || "/");
  useEffect(() => {
    const h = () => {
      setRoute(location.hash.slice(1) || "/");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  return route;
}

function App() {
  const route = useRoute();
  const [products, setProducts] = useState<Product[]>([]),
    [collections, setCollections] = useState<Category[]>([]),
    [config, setConfig] = useState<Config>({
      demo: false,
      whatsapp: "",
      shippingPaise: 0,
    }),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [bag, setBag] = useState(readBag),
    [menu, setMenu] = useState(false),
    [customer, setCustomer] = useState<Customer | null | undefined>(undefined);
  const refresh = () =>
    Promise.all([
      api<{ products: Product[] }>("/products?limit=6"),
      api<Config>("/config"),
      api<Category[]>("/categories"),
    ])
      .then(([p, c, cats]) => {
        setProducts(p.products);
        setConfig(c);
        setCollections(cats);
        setError("");
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  useEffect(() => {
    void refresh();
    api<{ customer: Customer | null }>("/customer/session")
      .then((r) => setCustomer(r.customer))
      .catch(() => setCustomer(null));
  }, []);
  useEffect(() => {
    localStorage.setItem("riwayat-bag", JSON.stringify(bag));
  }, [bag]);
  useEffect(() => {
    setMenu(false);
  }, [route]);
  const add = (p: Product, size: string) => {
    const stock = p.variants.find((v) => v.size === size)?.stock;
    const maxQty = stock === null ? 3 : Math.min(stock || 0, 3);
    setBag((old) => {
      const exists = old.find((v) => v.productId === p._id && v.size === size);
      if (exists)
        return old.map((v) =>
          v === exists
            ? { ...v, quantity: Math.min(v.quantity + 1, maxQty) }
            : v,
        );
      return [...old, { productId: p._id, size, quantity: 1 }];
    });
    location.hash = "/bag";
  };
  if (route.startsWith("/admin"))
    return (
      <Suspense
        fallback={
          <Container maxWidth="sm" sx={{ py: 8, textAlign: "center" }}>
            <Typography color="text.secondary">
              Loading administration…
            </Typography>
          </Container>
        }
      >
        <Admin config={config} route={route} onChange={refresh} />
      </Suspense>
    );
  const selectedCategory = collections.find((c) => route === "/shop/" + c.slug);
  const onHome = route === "/";
  const count = bag.reduce((s, i) => s + i.quantity, 0);
  const navItems = [
    { label: "Home", href: "#/" },
    { label: "Collections", href: "#/shop" },
    { label: "About", href: "#/about" },
    { label: "Contact Us", href: "#/contact" },
    { label: customer ? "My account" : "Account", href: "#/account" },
    { label: "My orders", href: "#/orders" },
  ];
  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <Box
        sx={{
          textAlign: "center",
          py: 1,
          px: 1.5,
          bgcolor: "#24221e",
          color: "#f4e8ce",
          fontSize: 11,
          letterSpacing: 2,
        }}
      >
        {config.demo
          ? "LOCAL DEMO · Illustrative products, not for sale"
          : "RIWAYAT · MEN’S OCCASION WEAR"}
      </Box>
      <AppBar
        position="sticky"
        color="inherit"
        elevation={0}
        sx={{
          bgcolor: "background.default",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Toolbar
          sx={{
            maxWidth: 1500,
            width: "100%",
            mx: "auto",
            minHeight: { xs: 72, md: 88 },
            justifyContent: "space-between",
          }}
        >
          <IconButton
            edge="start"
            aria-label="Toggle menu"
            onClick={() => setMenu(true)}
            sx={{ display: { md: "none" } }}
          >
            <MenuIcon />
          </IconButton>
          <Box
            component="a"
            href="#/"
            sx={{ display: "flex", alignItems: "center" }}
          >
            <Box
              component="img"
              src="/images/logo.png"
              alt="Riwayat"
              sx={{ width: { xs: 150, md: 200 }, height: "auto" }}
            />
          </Box>
          <Stack
            direction="row"
            spacing={3}
            sx={{ display: { xs: "none", md: "flex" } }}
          >
            {navItems.map((n) => (
              <Button
                key={n.href}
                href={n.href}
                color="inherit"
                sx={{
                  fontWeight: 400,
                  color:
                    route === n.href.slice(1)
                      ? "secondary.main"
                      : "text.primary",
                }}
              >
                {n.label}
              </Button>
            ))}
          </Stack>
          <IconButton href="#/bag" aria-label="Shopping bag" color="inherit">
            <Badge badgeContent={count} color="primary">
              <ShoppingBagOutlinedIcon />
            </Badge>
          </IconButton>
        </Toolbar>
      </AppBar>
      <Drawer anchor="left" open={menu} onClose={() => setMenu(false)}>
        <Box sx={{ width: 250, pt: 2 }}>
          <List>
            {navItems.map((n) => (
              <ListItemButton
                key={n.href}
                component="a"
                href={n.href}
                onClick={() => setMenu(false)}
              >
                <ListItemText primary={n.label} />
              </ListItemButton>
            ))}
          </List>
        </Box>
      </Drawer>
      {error && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={refresh}>
              Retry
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      <Box component="main" sx={{ flex: 1 }}>
        {onHome && (
          <>
            <Box sx={{ bgcolor: "#ece3d2", overflow: "hidden" }}>
              <Grid
                container
                sx={{ maxWidth: 1500, mx: "auto", minHeight: { md: 560 } }}
              >
                <Grid
                  size={{ xs: 12, md: 6 }}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    p: { xs: 4, md: 10 },
                  }}
                >
                  <Typography
                    variant="overline"
                    color="secondary.main"
                    sx={{ letterSpacing: 2.4, fontWeight: 700 }}
                  >
                    RIWAYAT / MEN'S ETHNIC WEAR
                  </Typography>
                  <Typography
                    variant="h1"
                    sx={{
                      fontSize: { xs: "2.6rem", md: "4.5rem" },
                      my: 2.5,
                      lineHeight: 1.06,
                    }}
                  >
                    Where heritage
                    <br />
                    meets{" "}
                    <Box
                      component="em"
                      sx={{ color: "#836128", fontStyle: "italic" }}
                    >
                      style.
                    </Box>
                  </Typography>
                  <Typography
                    color="text.secondary"
                    sx={{ maxWidth: 385, mb: 4 }}
                  >
                    Designed for the occasions that matter. Discover a modern
                    expression of Indian elegance.
                  </Typography>
                  <Box>
                    <Button variant="contained" size="large" href="#/shop">
                      Explore the collections ↗
                    </Button>
                  </Box>
                </Grid>
                <Grid
                  size={{ xs: 12, md: 6 }}
                  sx={{
                    position: "relative",
                    minHeight: { xs: 360, md: 560 },
                    bgcolor: "#d9c2a7",
                  }}
                >
                  <Box
                    component="img"
                    src="/images/open-jodhpuri.webp"
                    alt="Open Jodhpuri style inspiration"
                    sx={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: "center 32%",
                      position: "absolute",
                      inset: 0,
                    }}
                  />
                  <Box
                    sx={{
                      position: "absolute",
                      bottom: 24,
                      right: 24,
                      color: "white",
                      bgcolor: "#25211d99",
                      px: 1.75,
                      py: 1,
                      letterSpacing: 2,
                      fontSize: 10,
                    }}
                  >
                    THE OCCASION EDIT
                  </Box>
                </Grid>
              </Grid>
            </Box>
            <Container maxWidth="xl" sx={{ py: { xs: 6, md: 10 } }}>
              <Box sx={{ textAlign: "center", mb: 5 }}>
                <Typography
                  variant="overline"
                  color="secondary.main"
                  sx={{ letterSpacing: 2.4, fontWeight: 700 }}
                >
                  DISCOVER RIWAYAT
                </Typography>
                <Typography
                  variant="h2"
                  sx={{ fontSize: { xs: "2rem", md: "3rem" }, my: 1 }}
                >
                  Shop by collection
                </Typography>
                <Typography color="text.secondary">
                  Find a silhouette for your next special occasion.
                </Typography>
              </Box>
              {!collections.length && !loading && (
                <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
                  <Typography color="text.secondary">
                    New collections coming soon.
                  </Typography>
                </Paper>
              )}
              <Stack
                direction="row"
                spacing={{ xs: 1.5, md: 3 }}
                sx={{
                  overflowX: "auto",
                  pb: 1.5,
                  scrollSnapType: "x mandatory",
                  scrollbarWidth: "none",
                  "&::-webkit-scrollbar": { display: "none" },
                }}
              >
                {collections.map((c) => (
                  <Card
                    key={c._id}
                    component="a"
                    href={"#/shop/" + c.slug}
                    sx={{
                      flexShrink: 0,
                      width: { xs: "68%", sm: "42%", md: "22%" },
                      scrollSnapAlign: "start",
                      display: "block",
                      position: "relative",
                      aspectRatio: "3/4",
                      overflow: "hidden",
                      bgcolor: c.image ? "#dbc8ad" : "#77634c",
                      textDecoration: "none",
                      "&:hover img": { transform: "scale(1.035)" },
                    }}
                  >
                    {c.image && (
                      <Box
                        component="img"
                        src={c.image}
                        alt={c.name + " style inspiration"}
                        sx={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          transition: "transform .35s",
                        }}
                      />
                    )}
                    <Box
                      sx={{
                        position: "absolute",
                        inset: "30% 0 0",
                        background: "linear-gradient(transparent,#160e08be)",
                      }}
                    />
                    <Box
                      sx={{
                        position: "absolute",
                        inset: { xs: "auto 14px 14px", sm: "auto 24px 24px" },
                        color: "white",
                        zIndex: 1,
                      }}
                    >
                      <Typography
                        variant="h4"
                        sx={{
                          fontFamily: "Georgia, serif",
                          mb: 0.5,
                          fontSize: {
                            xs: "1.2rem",
                            sm: "1.75rem",
                            md: "2.125rem",
                          },
                        }}
                      >
                        {c.name}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          mb: 1.5,
                          opacity: 0.9,
                          display: { xs: "none", sm: "block" },
                        }}
                      >
                        {c.description}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{ borderBottom: "1px solid #ddd", pb: 0.5 }}
                      >
                        Explore ↗
                      </Typography>
                    </Box>
                  </Card>
                ))}
              </Stack>
            </Container>
            <Divider />
            <Container
              maxWidth="xl"
              sx={{ py: { xs: 6, md: 10 }, textAlign: "center" }}
            >
              <Box sx={{ mb: 5 }}>
                <Typography
                  variant="overline"
                  color="secondary.main"
                  sx={{ letterSpacing: 2.4, fontWeight: 700 }}
                >
                  THE COLLECTION
                </Typography>
                <Typography
                  variant="h2"
                  sx={{ fontSize: { xs: "2rem", md: "3rem" }, mt: 1 }}
                >
                  Discover the latest
                </Typography>
              </Box>
              {loading ? (
                <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
                  <Typography color="text.secondary">
                    Loading collection…
                  </Typography>
                </Paper>
              ) : (
                <Stack
                  direction="row"
                  spacing={{ xs: 1.5, md: 3 }}
                  sx={{
                    overflowX: "auto",
                    pb: 1.5,
                    scrollSnapType: "x mandatory",
                    textAlign: "left",
                    scrollbarWidth: "none",
                    "&::-webkit-scrollbar": { display: "none" },
                  }}
                >
                  {products.slice(0, 6).map((p) => (
                    <Card
                      key={p._id}
                      component="a"
                      href={"#/product/" + p._id}
                      sx={{
                        flexShrink: 0,
                        width: { xs: "62%", sm: "42%", md: "22%" },
                        scrollSnapAlign: "start",
                        display: "flex",
                        flexDirection: "column",
                        textDecoration: "none",
                        color: "inherit",
                        overflow: "visible",
                        "& img": { transition: "transform 0.35s" },
                        "&:hover img": { transform: "scale(1.04)" },
                      }}
                    >
                      <CardMedia
                        component="img"
                        image={p.images[0]}
                        alt={p.name}
                        loading="lazy"
                        sx={{
                          aspectRatio: "3/4",
                          objectFit: "cover",
                          bgcolor: "#dfcdb8",
                        }}
                      />
                      <CardContent
                        sx={{
                          p: { xs: 1.25, sm: 2 },
                          flexGrow: 1,
                          display: "flex",
                          flexDirection: "column",
                        }}
                      >
                        <Typography variant="caption" color="text.secondary">
                          {collections.find((c) => c._id === p.category)?.name}
                        </Typography>
                        <Typography
                          variant="h6"
                          noWrap
                          sx={{
                            fontFamily: "Georgia, serif",
                            my: 0.5,
                            fontSize: { xs: "0.95rem", sm: "1.25rem" },
                          }}
                        >
                          {p.name}
                        </Typography>
                        <Typography
                          variant="subtitle1"
                          sx={{ fontWeight: 600, mt: 0.5 }}
                        >
                          {money(p.pricePaise)}
                        </Typography>
                      </CardContent>
                    </Card>
                  ))}
                </Stack>
              )}
              <Button variant="text" href="#/shop" sx={{ mt: 4 }}>
                View all pieces →
              </Button>
            </Container>
          </>
        )}
        {route.startsWith("/shop") && (
          <ShopPage
            route={route}
            collections={collections}
            loadingMeta={loading}
            selectedCategory={selectedCategory}
          />
        )}
        {route.startsWith("/product/") && (
          <ProductDetail
            key={route}
            product={products.find((p) => p._id === route.split("/").pop())}
            loading={loading}
            onAdd={add}
          />
        )}
        {route === "/bag" && (
          <Bag
            products={products}
            bag={bag}
            setBag={setBag}
            shipping={config.shippingPaise}
          />
        )}
        {route === "/checkout" &&
          (customer === undefined ? (
            <Container maxWidth="md" sx={{ py: 6 }}>
              <Typography color="text.secondary">
                Checking your session…
              </Typography>
            </Container>
          ) : customer ? (
            <Checkout
              key={customer.email}
              products={products}
              bag={bag}
              config={config}
              customer={customer}
              clear={() => setBag([])}
              onSessionExpired={() => setCustomer(null)}
            />
          ) : (
            <Account
              key="checkout-auth"
              customer={customer}
              onChange={setCustomer}
              googleClientId={config.googleClientId}
              returnToCheckout
            />
          ))}
        {(route === "/account" || route === "/account/checkout") && (
          <Account
            key={route}
            customer={customer}
            onChange={setCustomer}
            googleClientId={config.googleClientId}
            returnToCheckout={route.endsWith("/checkout")}
          />
        )}
        {(route === "/orders" || route.startsWith("/orders/")) && (
          <MyOrders
            key={route + "-" + (customer?.email || "anonymous")}
            customer={customer}
            reference={route.startsWith("/orders/") ? route.slice(8) : ""}
            whatsapp={config.whatsapp}
          />
        )}
        {route === "/about" && (
          <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
            <Typography
              variant="overline"
              color="secondary.main"
              sx={{ letterSpacing: 2.4, fontWeight: 700 }}
            >
              ABOUT RIWAYAT
            </Typography>
            <Typography variant="h2" sx={{ my: 2 }}>
              About Riwayat
            </Typography>
            <Stack spacing={2} sx={{ mb: 3 }}>
              <Typography>
                <strong>Rooted in Tradition. Styled for Today.</strong>
              </Typography>
              <Typography>
                At Riwayat, we believe ethnic wear is more than just clothing —
                it is an expression of culture, individuality and timeless
                elegance.
              </Typography>
              <Typography>
                Our collection brings together the richness of Indian heritage
                and the sophistication of contemporary fashion. From elegant
                Open Jodhpuri suits and statement Indo-Western ensembles to
                celebrity-inspired designs, our styles are thoughtfully selected
                for the modern man.
              </Typography>
              <Typography>
                Whether you're dressing for a wedding, festive celebration,
                engagement or a special occasion, Riwayat helps you make a
                lasting impression.
              </Typography>
              <Typography>
                With a focus on refined designs, distinctive details and
                effortless style, our vision is to make exceptional ethnic
                fashion accessible to every man who appreciates tradition with a
                modern touch.
              </Typography>
              <Typography>
                <strong>
                  Celebrate your heritage. Define your style. Wear Riwayat.
                </strong>
              </Typography>
            </Stack>
            <Button variant="contained" href="#/shop">
              Explore collections →
            </Button>
          </Container>
        )}
        {(route === "/contact" || route === "/socials") && (
          <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
            <Typography
              variant="overline"
              color="secondary.main"
              sx={{ fontWeight: 700, letterSpacing: 2.4 }}
            >
              CONNECT WITH RIWAYAT
            </Typography>
            <Typography variant="h2" sx={{ mt: 0.5, mb: 4 }}>
              Contact Us
            </Typography>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, sm: 6, md: config.whatsapp ? 4 : 6 }}>
                <Card
                  sx={{
                    p: 3,
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                  }}
                >
                  <Box>
                    <InstagramIcon
                      color="secondary"
                      sx={{ fontSize: 32, mb: 1.5 }}
                    />
                    <Typography variant="h6" gutterBottom>
                      Instagram
                    </Typography>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mb: 2.5 }}
                    >
                      @riwayat.ethnic · Latest collections, styling &amp; DMs.
                    </Typography>
                  </Box>
                  <Button
                    variant="contained"
                    href="https://www.instagram.com/riwayat.ethnic/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Message @riwayat.ethnic ↗
                  </Button>
                </Card>
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: config.whatsapp ? 4 : 6 }}>
                <Card
                  sx={{
                    p: 3,
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                  }}
                >
                  <Box>
                    <YouTubeIcon color="error" sx={{ fontSize: 32, mb: 1.5 }} />
                    <Typography variant="h6" gutterBottom>
                      YouTube
                    </Typography>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mb: 2.5 }}
                    >
                      @riwayat.ethnic · Lookbooks &amp; collection showcases.
                    </Typography>
                  </Box>
                  <Button
                    variant="contained"
                    href="https://www.youtube.com/@riwayat.ethnic"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Watch on YouTube ↗
                  </Button>
                </Card>
              </Grid>
              {config.whatsapp && (
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <Card
                    sx={{
                      p: 3,
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                    }}
                  >
                    <Box>
                      <WhatsAppIcon
                        color="success"
                        sx={{ fontSize: 32, mb: 1.5 }}
                      />
                      <Typography variant="h6" gutterBottom>
                        WhatsApp
                      </Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 2.5 }}
                      >
                        Sizing, availability &amp; order assistance.
                      </Typography>
                    </Box>
                    <Button
                      variant="contained"
                      color="success"
                      href={"https://wa.me/" + config.whatsapp}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Chat on WhatsApp ↗
                    </Button>
                  </Card>
                </Grid>
              )}
            </Grid>
          </Container>
        )}
        {route === "/order-info" && (
          <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
            <Typography
              variant="overline"
              color="secondary.main"
              sx={{ letterSpacing: 2.4, fontWeight: 700 }}
            >
              CUSTOMER CARE
            </Typography>
            <Typography variant="h2" sx={{ my: 2 }}>
              How Orders Work
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              At Riwayat, we aim to make your shopping experience simple,
              convenient and personalised. From placing your order to receiving
              your outfit, our team is here to assist you.
            </Typography>
            <Stack spacing={1.5} sx={{ mb: 4 }}>
              <Accordion defaultExpanded variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    1. Place Your Order
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <ul>
                      <li>
                        Explore our exclusive collection of men's ethnic wear.
                      </li>
                      <li>Select your preferred outfit, size and quantity.</li>
                      <li>Add the product to your shopping bag.</li>
                      <li>Sign in or create an account.</li>
                      <li>Enter your delivery details and place your order.</li>
                    </ul>
                    <Typography variant="body2">
                      No online payment is required at the time of placing your
                      order.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    2. Order Confirmation &amp; Payment
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      Once your order is placed, our team will connect with you
                      via WhatsApp to:
                    </Typography>
                    <ul>
                      <li>Confirm product availability.</li>
                      <li>Verify your selected size and order details.</li>
                      <li>Confirm your delivery address.</li>
                      <li>
                        Share the final payable amount and payment instructions.
                      </li>
                    </ul>
                    <Typography variant="body2">
                      Your order will be confirmed and processed once payment
                      has been successfully received and verified.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    3. Shipping &amp; Delivery
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      We offer shipping across India, subject to courier service
                      availability at your PIN code.
                    </Typography>
                    <ul>
                      <li>Orders are processed after payment confirmation.</li>
                      <li>
                        Applicable shipping charges will be communicated before
                        payment.
                      </li>
                      <li>Orders are dispatched through courier partners.</li>
                      <li>
                        Delivery timelines may vary depending on your location,
                        product availability and courier service.
                      </li>
                      <li>
                        Delays may occur during festive seasons, public holidays
                        or circumstances beyond our control.
                      </li>
                    </ul>
                    <Typography variant="body2">
                      Please ensure that your delivery address, PIN code and
                      contact number are accurate to avoid delivery issues.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    4. Track Your Order
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      You can track your order anytime by signing in to your
                      Riwayat account and visiting the{" "}
                      <strong>My Orders</strong> section.
                    </Typography>
                    <Typography variant="body2">
                      Your order will display one of the following statuses:
                    </Typography>
                    <ul>
                      <li>
                        <strong>Pending Payment:</strong> Your order has been
                        placed and is awaiting payment confirmation.
                      </li>
                      <li>
                        <strong>Confirmed:</strong> Your payment has been
                        verified and your order is being processed.
                      </li>
                      <li>
                        <strong>Shipped:</strong> Your order has been
                        dispatched.
                      </li>
                      <li>
                        <strong>Delivered:</strong> Your order has been
                        successfully delivered.
                      </li>
                      <li>
                        <strong>Cancelled:</strong> Your order has been
                        cancelled.
                      </li>
                    </ul>
                    <Typography variant="body2">
                      Once your order is dispatched, the courier partner's name
                      and tracking ID will be available in your order details.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    5. Returns &amp; Exchanges
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      We want you to be satisfied with your Riwayat purchase.
                    </Typography>
                    <Typography variant="body2">
                      If you receive a damaged, defective or incorrect product,
                      please contact our team via WhatsApp with your order
                      reference and relevant photographs.
                    </Typography>
                    <ul>
                      <li>
                        Return or exchange requests must be raised within
                        [return window] of delivery.
                      </li>
                      <li>
                        Products must be unused, unworn, unwashed and in their
                        original condition, with all original tags and packaging
                        intact.
                      </li>
                      <li>
                        Size exchanges are subject to our exchange policy and
                        product availability.
                      </li>
                      <li>
                        Return and exchange shipping charges will be handled
                        according to the applicable policy.
                      </li>
                      <li>
                        Eligible refunds, where applicable, will be processed
                        after inspection of the returned product.
                      </li>
                    </ul>
                    <Typography variant="body2">
                      Please contact our team before sending any product back.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    6. Order Cancellation
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      If you wish to cancel or modify your order, please contact
                      our team via WhatsApp as soon as possible.
                    </Typography>
                    <Typography variant="body2">
                      Cancellation eligibility and any applicable refund will
                      depend on the processing and dispatch status of your
                      order.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
              <Accordion variant="outlined">
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Typography sx={{ fontWeight: 600 }}>
                    7. Need Assistance?
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      Whether you need help selecting the right size, confirming
                      your payment, tracking your shipment or requesting an
                      exchange, our team is here to help.
                    </Typography>
                    <Typography variant="body2">
                      Simply connect with us through WhatsApp for personalised
                      assistance.
                    </Typography>
                  </Stack>
                </AccordionDetails>
              </Accordion>
            </Stack>
            <Typography align="center" sx={{ fontWeight: 600 }}>
              Riwayat — Rooted in Tradition. Styled for Today.
            </Typography>
          </Container>
        )}
      </Box>
      <Box
        component="footer"
        sx={{
          bgcolor: "#24221e",
          color: "#eee5d6",
          py: 6,
          px: "6%",
          borderTop: "1px solid #8c7139",
          "& a": {
            color: "#eee5d6",
            textDecoration: "none",
            "&:hover": { color: "#d6b67a" },
          },
        }}
      >
        <Grid container spacing={4} sx={{ maxWidth: 1500, mx: "auto" }}>
          <Grid size={{ xs: 12, md: 6 }}>
            <Box
              component="img"
              src="/images/logo.png"
              alt="Riwayat"
              sx={{ bgcolor: "#f8f5ef", width: 190, mb: 1.5 }}
            />
            <Typography variant="body2">Men’s ethnic wear · India</Typography>
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <Typography variant="subtitle2" sx={{ color: "#d6b67a", mb: 1.5 }}>
              Explore
            </Typography>
            <Stack spacing={1}>
              <a href="#/shop">Collections</a>
              <a href="#/about">About us</a>
              <a href="#/contact">Contact Us</a>
            </Stack>
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <Typography variant="subtitle2" sx={{ color: "#d6b67a", mb: 1.5 }}>
              Customer care
            </Typography>
            <Stack spacing={1}>
              <a href="#/order-info">How orders work</a>
              <a href="#/account">My account</a>
              <a href="#/orders">My orders / Track order</a>
              <a href="#/bag">Your bag</a>
              {config.whatsapp && (
                <a href={"https://wa.me/" + config.whatsapp}>WhatsApp</a>
              )}
            </Stack>
          </Grid>
        </Grid>
        <Divider
          sx={{ borderColor: "#554d42", my: 3, maxWidth: 1500, mx: "auto" }}
        />
        <Stack
          direction="row"
          sx={{
            justifyContent: "space-between",
            maxWidth: 1500,
            mx: "auto",
            fontSize: 12,
            color: "#bfb4a5",
          }}
        >
          <span>© {new Date().getFullYear()} Riwayat</span>
          <a href="#/admin">Admin</a>
        </Stack>
      </Box>
    </Box>
  );
}

function ShopPage({
  route,
  collections,
  loadingMeta,
  selectedCategory,
}: {
  route: string;
  collections: Category[];
  loadingMeta: boolean;
  selectedCategory?: Category;
}) {
  const [items, setItems] = useState<Product[]>([]),
    [loading, setLoading] = useState(true),
    [nextCursor, setNextCursor] = useState<string | null>(null),
    [hasMore, setHasMore] = useState(false),
    [cursorStack, setCursorStack] = useState<(string | undefined)[]>([]),
    [currentCursor, setCurrentCursor] = useState<string | undefined>(undefined);
  const catId = route === "/shop" ? "" : selectedCategory?._id;
  const fetchPage = (cursor?: string) => {
    if (route !== "/shop" && !selectedCategory) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const url =
      "/products?limit=12" +
      (catId ? "&category=" + encodeURIComponent(catId) : "") +
      (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
    api<{ products: Product[]; nextCursor: string | null; hasMore: boolean }>(
      url,
    )
      .then((r) => {
        setItems(r.products);
        setNextCursor(r.nextCursor);
        setHasMore(r.hasMore);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (!loadingMeta) {
      setCursorStack([]);
      setCurrentCursor(undefined);
      fetchPage(undefined);
    }
  }, [route, catId, loadingMeta]);
  const goNext = () => {
    if (!hasMore || !nextCursor || loading) return;
    setCursorStack((s) => [...s, currentCursor]);
    setCurrentCursor(nextCursor);
    fetchPage(nextCursor);
  };
  const goPrev = () => {
    if (!cursorStack.length || loading) return;
    const prev = cursorStack[cursorStack.length - 1];
    setCursorStack((s) => s.slice(0, -1));
    setCurrentCursor(prev);
    fetchPage(prev);
  };
  return (
    <Container maxWidth="xl" sx={{ py: { xs: 5, md: 8 } }}>
      <Box sx={{ textAlign: "center", mb: 4 }}>
        <Typography
          variant="overline"
          color="secondary.main"
          sx={{ fontWeight: 700, letterSpacing: 2.4 }}
        >
          RIWAYAT COLLECTIONS
        </Typography>
        <Typography
          variant="h2"
          sx={{ fontSize: { xs: "2.2rem", md: "3.2rem" }, my: 1 }}
        >
          {route === "/shop"
            ? "All collections"
            : selectedCategory?.name ||
              (loadingMeta ? "Loading collection…" : "Collection unavailable")}
        </Typography>
        {selectedCategory?.description && (
          <Typography color="text.secondary">
            {selectedCategory.description}
          </Typography>
        )}
      </Box>
      <Stack
        direction="row"
        spacing={1}
        sx={{
          mb: 4,
          overflowX: "auto",
          pb: 0.5,
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          justifyContent: { md: "safe center" },
        }}
      >
        <Button
          variant={route === "/shop" ? "contained" : "outlined"}
          href="#/shop"
          sx={{ flexShrink: 0, borderRadius: 999, px: 2.5 }}
        >
          All
        </Button>
        {collections.map((c) => (
          <Button
            key={c.slug}
            variant={route === "/shop/" + c.slug ? "contained" : "outlined"}
            href={"#/shop/" + c.slug}
            sx={{ flexShrink: 0, borderRadius: 999, px: 2.5 }}
          >
            {c.name}
          </Button>
        ))}
      </Stack>
      {!loadingMeta && route !== "/shop" && !selectedCategory ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
          <Typography color="text.secondary">
            This collection is no longer available.{" "}
            <a href="#/shop">Browse all collections</a>
          </Typography>
        </Paper>
      ) : (
        <>
          <ProductGrid
            products={items}
            categories={collections}
            loading={loading || loadingMeta}
          />
          {(cursorStack.length > 0 || hasMore) && (
            <Stack
              direction="row"
              spacing={2}
              sx={{ justifyContent: "center", alignItems: "center", mt: 4 }}
            >
              <Button
                variant="outlined"
                size="small"
                disabled={!cursorStack.length || loading}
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
                disabled={!hasMore || !nextCursor || loading}
                onClick={goNext}
              >
                Next →
              </Button>
            </Stack>
          )}
        </>
      )}
    </Container>
  );
}

function ProductGrid({
  products,
  categories,
  loading,
}: {
  products: Product[];
  categories: Category[];
  loading: boolean;
}) {
  if (loading)
    return (
      <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
        <Typography color="text.secondary">Loading collection…</Typography>
      </Paper>
    );
  if (!products.length)
    return (
      <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
        <Typography variant="h6" gutterBottom>
          New pieces coming soon
        </Typography>
        <Typography color="text.secondary">
          Explore our collections again soon.
        </Typography>
      </Paper>
    );
  return (
    <Grid container spacing={{ xs: 1.5, md: 3 }} sx={{ textAlign: "left" }}>
      {products.map((p) => (
        <Grid size={{ xs: 6, sm: 6, md: 3 }} key={p._id}>
          <Card
            component="a"
            href={"#/product/" + p._id}
            sx={{
              display: "flex",
              flexDirection: "column",
              textDecoration: "none",
              color: "inherit",
              height: "100%",
              overflow: "visible",
              "& img": { transition: "transform 0.35s" },
              "&:hover img": { transform: "scale(1.04)" },
            }}
          >
            <CardMedia
              component="img"
              image={p.images[0]}
              alt={p.name}
              loading="lazy"
              sx={{
                aspectRatio: "3/4",
                objectFit: "cover",
                bgcolor: "#dfcdb8",
              }}
            />
            <CardContent
              sx={{
                p: { xs: 1.25, sm: 2 },
                flexGrow: 1,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <Typography variant="caption" color="text.secondary">
                {categories.find((c) => c._id === p.category)?.name}
              </Typography>
              <Typography
                variant="h6"
                noWrap
                sx={{
                  fontFamily: "Georgia, serif",
                  my: 0.5,
                  fontSize: { xs: "0.95rem", sm: "1.25rem" },
                }}
              >
                {p.name}
              </Typography>
              <Typography
                variant="subtitle1"
                sx={{ fontWeight: 600, mt: 0.5 }}
              >
                {money(p.pricePaise)}
              </Typography>
              {p.variants.every((v) => v.stock === 0) && (
                <Typography variant="caption" color="text.secondary">
                  Sold out
                </Typography>
              )}
            </CardContent>
          </Card>
        </Grid>
      ))}
    </Grid>
  );
}

function ProductDetail({
  product: p,
  loading,
  onAdd,
}: {
  product?: Product;
  loading: boolean;
  onAdd: (p: Product, s: string) => void;
}) {
  const [size, setSize] = useState(""),
    [photo, setPhoto] = useState(0);
  if (!p)
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {loading ? "Loading…" : "Product not available."}
          </Typography>
          <Button variant="outlined" href="#/shop">
            Back to collections
          </Button>
        </Paper>
      </Container>
    );
  return (
    <Container maxWidth="xl" sx={{ py: { xs: 4, md: 8 } }}>
      <Grid
        container
        spacing={{ xs: 4, md: 8 }}
        sx={{ alignItems: "flex-start" }}
      >
        <Grid size={{ xs: 12, md: 6 }}>
          <Box
            component="img"
            src={p.images[photo] || p.images[0]}
            alt={p.name}
            sx={{
              width: "100%",
              aspectRatio: "3/4",
              objectFit: "cover",
              display: "block",
            }}
          />
          {p.images.length > 1 && (
            <Stack
              direction="row"
              spacing={1.5}
              sx={{ mt: 1.5, overflowX: "auto", pb: 0.5 }}
            >
              {p.images.map((im, i) => (
                <Box
                  key={i}
                  component="button"
                  type="button"
                  onClick={() => setPhoto(i)}
                  sx={{
                    p: 0.5,
                    flexShrink: 0,
                    border:
                      photo === i ? "2px solid #25211d" : "1px solid #ded6c7",
                    bgcolor: "transparent",
                    cursor: "pointer",
                  }}
                >
                  <Box
                    component="img"
                    src={im}
                    alt={"View " + (i + 1)}
                    sx={{
                      width: 72,
                      height: 92,
                      objectFit: "cover",
                      display: "block",
                    }}
                  />
                </Box>
              ))}
            </Stack>
          )}
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Button variant="text" href="#/shop" sx={{ mb: 2, px: 0 }}>
            ← Collections
          </Button>
          <Typography
            variant="h2"
            sx={{ fontSize: { xs: "2.2rem", md: "3.5rem" }, mb: 1 }}
          >
            {p.name}
          </Typography>
          {!!p.productCode && (
            <Typography
              variant="body1"
              color="text.secondary"
              sx={{ mb: 1.5, fontWeight: 500 }}
            >
              Product Code: {p.productCode}
            </Typography>
          )}
          <Typography variant="h5" sx={{ mb: 3 }}>
            {money(p.pricePaise)}
          </Typography>
          <Box sx={{ mb: 2.5 }}>
            <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
              Select size
            </Typography>
            <Stack
              direction="row"
              spacing={1}
              useFlexGap
              sx={{ flexWrap: "wrap" }}
            >
              {[...p.variants]
                .sort((a, b) => Number(a.size) - Number(b.size))
                .map((v) => (
                  <Button
                    key={v.size}
                    variant={size === v.size ? "contained" : "outlined"}
                    disabled={v.stock === 0}
                    onClick={() => setSize(size === v.size ? "" : v.size)}
                    sx={{ minWidth: 54 }}
                  >
                    {v.size}
                    {v.stock === 0 ? " (Sold out)" : ""}
                  </Button>
                ))}
            </Stack>
          </Box>
          <Button
            variant="contained"
            size="large"
            fullWidth
            disabled={!size}
            onClick={() => onAdd(p, size)}
            sx={{ mb: 1.5 }}
          >
            Add to bag →
          </Button>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mb: 3 }}
          >
            Availability will be confirmed before payment.
          </Typography>
          <Typography
            color="text.secondary"
            sx={{ whiteSpace: "pre-line", mb: 3 }}
          >
            {p.description}
          </Typography>
          {!!p.highlights?.length && (
            <Accordion defaultExpanded variant="outlined">
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography sx={{ fontWeight: 600 }}>
                  Product Highlights
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  {p.highlights.map((h, i) => (
                    <li key={i}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ py: 0.25 }}
                      >
                        {h}
                      </Typography>
                    </li>
                  ))}
                </ul>
              </AccordionDetails>
            </Accordion>
          )}
          {!!p.washCare && (
            <Accordion variant="outlined">
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography sx={{ fontWeight: 600 }}>
                  Wash &amp; Care
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <Typography variant="body2" color="text.secondary">
                  {p.washCare}
                </Typography>
              </AccordionDetails>
            </Accordion>
          )}
          {!!p.additionalInfo && (
            <Accordion variant="outlined">
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography sx={{ fontWeight: 600 }}>
                  Additional Information
                </Typography>
              </AccordionSummary>
              <AccordionDetails>
                <Typography variant="body2" color="text.secondary">
                  {p.additionalInfo}
                </Typography>
              </AccordionDetails>
            </Accordion>
          )}
        </Grid>
      </Grid>
    </Container>
  );
}
const resolve = (products: Product[], bag: BagItem[]) =>
  bag.map((i) => ({ ...i, p: products.find((p) => p._id === i.productId) }));

function Bag({
  products,
  bag,
  setBag,
  shipping,
}: {
  products: Product[];
  bag: BagItem[];
  setBag: React.Dispatch<React.SetStateAction<BagItem[]>>;
  shipping: number;
}) {
  const rows = resolve(products, bag);
  const subtotal = rows.reduce(
    (s, r) => s + (r.p?.pricePaise || 0) * r.quantity,
    0,
  );
  const maxFor = (r: { p?: Product; size: string }) => {
    const s = r.p?.variants.find((v) => v.size === r.size)?.stock;
    return s === null ? 3 : Math.min(3, s || 0);
  };
  const valid =
    rows.length > 0 &&
    rows.every((r) => {
      if (!r.p) return false;
      const s = r.p.variants.find((v) => v.size === r.size)?.stock;
      return s === null || (s !== undefined && s >= r.quantity);
    });
  return (
    <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
      <Typography variant="h2" sx={{ mb: 4 }}>
        Your bag
      </Typography>
      {!rows.length ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Your bag is empty.
          </Typography>
          <Button variant="contained" href="#/shop">
            Explore collections
          </Button>
        </Paper>
      ) : (
        <Stack spacing={2}>
          {rows.map((r) => (
            <Paper key={r.productId + r.size} variant="outlined" sx={{ p: 2 }}>
              <Stack
                direction="row"
                spacing={2.5}
                sx={{ alignItems: "center" }}
              >
                {r.p && (
                  <Box
                    component="a"
                    href={"#/product/" + r.productId}
                    sx={{
                      flexShrink: 0,
                      display: "block",
                      "& img": { transition: "transform 0.35s" },
                      "&:hover img": { transform: "scale(1.06)" },
                    }}
                  >
                    <Box
                      component="img"
                      src={r.p.images[0]}
                      alt={r.p.name}
                      sx={{
                        width: { xs: 80, sm: 100 },
                        height: { xs: 104, sm: 130 },
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                  </Box>
                )}
                <Box sx={{ flex: 1 }}>
                  <Typography
                    variant="subtitle1"
                    component="a"
                    href={"#/product/" + r.productId}
                    sx={{
                      fontWeight: 600,
                      textDecoration: "none",
                      color: "inherit",
                      "&:hover": { color: "secondary.main" },
                    }}
                  >
                    {r.p?.name || "Product unavailable"}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 1.5 }}
                  >
                    Size {r.size} ·{" "}
                    {r.p ? money(r.p.pricePaise) : "Unavailable"}
                  </Typography>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "center" }}
                  >
                    <Button
                      variant="outlined"
                      size="small"
                      onClick={() =>
                        setBag((b) =>
                          b
                            .map((i) =>
                              i.productId === r.productId && i.size === r.size
                                ? { ...i, quantity: i.quantity - 1 }
                                : i,
                            )
                            .filter((i) => i.quantity > 0),
                        )
                      }
                    >
                      −
                    </Button>
                    <Typography sx={{ px: 1 }}>{r.quantity}</Typography>
                    <Button
                      variant="outlined"
                      size="small"
                      disabled={!r.p || r.quantity >= maxFor(r)}
                      onClick={() =>
                        setBag((b) =>
                          b.map((i) =>
                            i.productId === r.productId && i.size === r.size
                              ? { ...i, quantity: i.quantity + 1 }
                              : i,
                          ),
                        )
                      }
                    >
                      +
                    </Button>
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() =>
                        setBag((b) =>
                          b.filter(
                            (i) =>
                              i.productId !== r.productId || i.size !== r.size,
                          ),
                        )
                      }
                    >
                      Remove
                    </Button>
                  </Stack>
                </Box>
              </Stack>
            </Paper>
          ))}
          <Divider sx={{ my: 2 }} />
          <Stack spacing={1} sx={{ py: 1 }}>
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
              <Typography>Subtotal</Typography>
              <Typography sx={{ fontWeight: 600 }}>
                {money(subtotal)}
              </Typography>
            </Stack>
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
              <Typography>Shipping</Typography>
              <Typography sx={{ fontWeight: 600 }}>
                {shipping ? money(shipping) : "Free"}
              </Typography>
            </Stack>
            <Stack direction="row" sx={{ justifyContent: "space-between" }}>
              <Typography variant="h6">Total</Typography>
              <Typography variant="h6">{money(subtotal + shipping)}</Typography>
            </Stack>
          </Stack>
          <Divider sx={{ mb: 2 }} />
          {valid ? (
            <Box>
              <Button
                variant="contained"
                size="large"
                href="#/checkout"
                sx={{ width: { xs: "100%", sm: "auto" } }}
              >
                Proceed to checkout →
              </Button>
            </Box>
          ) : (
            <Alert severity="error">
              Update unavailable items before checkout.
            </Alert>
          )}
        </Stack>
      )}
    </Container>
  );
}

function Checkout({
  products,
  bag,
  config,
  customer: account,
  clear,
  onSessionExpired,
}: {
  products: Product[];
  bag: BagItem[];
  config: Config;
  customer: Customer;
  clear: () => void;
  onSessionExpired: () => void;
}) {
  const [status, setStatus] = useState(""),
    [pending, setPending] = useState(false),
    [receipt, setReceipt] = useState<{
      orderId: string;
      orderNumber?: number;
      totalPaise: number;
    } | null>(null),
    [requestId] = useState(() => crypto.randomUUID()),
    [addresses, setAddresses] = useState<SavedAddress[]>([]),
    [selectedId, setSelectedId] = useState<string>("new");
  useEffect(() => {
    api<{ addresses: SavedAddress[] }>("/customer/addresses")
      .then((r) => {
        setAddresses(r.addresses);
        const def = r.addresses.find((a) => a.isDefault) || r.addresses[0];
        if (def) setSelectedId(def._id);
      })
      .catch(() => {});
  }, []);
  const selected = addresses.find((a) => a._id === selectedId);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setStatus("");
    const customer = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const result = await api<{
        orderId: string;
        orderNumber?: number;
        totalPaise: number;
      }>("/orders", json("POST", { customer, items: bag, requestId }));
      setReceipt(result);
      clear();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else setStatus((err as Error).message);
    } finally {
      setPending(false);
    }
  }
  if (receipt)
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Paper variant="outlined" sx={{ p: 4 }}>
          <Typography variant="h3" gutterBottom>
            Order received
          </Typography>
          <Typography sx={{ mb: 1 }}>
            Order:{" "}
            <strong>
              {receipt.orderNumber
                ? "#" + receipt.orderNumber
                : receipt.orderId}
            </strong>
          </Typography>
          <Typography sx={{ mb: 1 }}>
            Total: {money(receipt.totalPaise)}
          </Typography>
          <Typography color="text.secondary" sx={{ mb: 3 }}>
            Your order is awaiting availability and payment confirmation. No
            payment has been collected.
          </Typography>
          {config.whatsapp && (
            <Button
              variant="contained"
              href={
                "https://wa.me/" +
                config.whatsapp +
                "?text=" +
                encodeURIComponent(
                  "Hi Riwayat, I placed order " +
                    (receipt.orderNumber
                      ? "#" + receipt.orderNumber
                      : receipt.orderId) +
                    ". Please confirm availability and payment details.",
                )
              }
              target="_blank"
              rel="noreferrer"
              sx={{ mb: 2 }}
            >
              Contact us on WhatsApp ↗
            </Button>
          )}
          <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
            <Button variant="text" href={"#/orders/" + receipt.orderId}>
              Track this order →
            </Button>
            <Button variant="text" href="#/shop">
              Continue shopping
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            Your order appears in My Orders.
          </Typography>
        </Paper>
      </Container>
    );
  if (!bag.length)
    return (
      <Container maxWidth="md" sx={{ py: 6 }}>
        <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
          <Typography sx={{ mb: 2 }}>Your bag is empty.</Typography>
          <Button variant="contained" href="#/shop">
            Shop now
          </Button>
        </Paper>
      </Container>
    );
  const subtotal = resolve(products, bag).reduce(
    (s, r) => s + (r.p?.pricePaise || 0) * r.quantity,
    0,
  );
  return (
    <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
      <Typography variant="h2" sx={{ mb: 3 }}>
        Checkout
      </Typography>
      {addresses.length > 0 && (
        <Box sx={{ mb: 3 }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>
            Saved addresses
          </Typography>
          <RadioGroup
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <Stack spacing={1.5}>
              {addresses.map((a) => (
                <Card key={a._id} sx={{ p: 1.5 }}>
                  <FormControlLabel
                    value={a._id}
                    control={<Radio />}
                    label={
                      <Box>
                        <Stack
                          direction="row"
                          spacing={1}
                          sx={{ alignItems: "center" }}
                        >
                          <Typography sx={{ fontWeight: 600 }}>
                            {a.name}
                          </Typography>
                          {a.isDefault && (
                            <Chip
                              label="Default"
                              size="small"
                              color="secondary"
                            />
                          )}
                        </Stack>
                        <Typography variant="body2" color="text.secondary">
                          {a.phone} · {a.address}, {a.city}, {a.state} {a.pin}
                        </Typography>
                      </Box>
                    }
                  />
                </Card>
              ))}
              <Card sx={{ p: 1.5 }}>
                <FormControlLabel
                  value="new"
                  control={<Radio />}
                  label="Use a new address"
                />
              </Card>
            </Stack>
          </RadioGroup>
        </Box>
      )}
      <Stack key={selectedId} component="form" spacing={2} onSubmit={submit}>
        <Typography variant="h6">Contact &amp; delivery details</Typography>
        <TextField
          label="Full name"
          name="name"
          autoComplete="name"
          defaultValue={selected?.name || account.name}
          required
          slotProps={{ htmlInput: { minLength: 2 } }}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          value={account.email}
          slotProps={{ input: { readOnly: true } }}
          required
        />
        <TextField
          label="WhatsApp number (+91)"
          name="phone"
          slotProps={{
            htmlInput: { inputMode: "numeric", pattern: "[6-9][0-9]{9}" },
          }}
          defaultValue={selected?.phone || ""}
          placeholder="10-digit mobile number"
          required
        />
        <TextField
          label="Complete address"
          name="address"
          multiline
          rows={2}
          autoComplete="street-address"
          defaultValue={selected?.address || ""}
          required
          slotProps={{ htmlInput: { minLength: 8 } }}
        />
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label="City"
            name="city"
            fullWidth
            autoComplete="address-level2"
            defaultValue={selected?.city || ""}
            required
          />
          <FormControl fullWidth required>
            <InputLabel>State / Union territory</InputLabel>
            <Select
              label="State / Union territory"
              name="state"
              defaultValue={selected?.state || ""}
            >
              <ListSubheader>States</ListSubheader>
              {indianStates.map((state) => (
                <MenuItem key={state} value={state}>
                  {state}
                </MenuItem>
              ))}
              <ListSubheader>Union territories</ListSubheader>
              {indianUnionTerritories.map((state) => (
                <MenuItem key={state} value={state}>
                  {state}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Stack>
        <TextField
          label="PIN code"
          name="pin"
          slotProps={{
            htmlInput: {
              inputMode: "numeric",
              pattern: "[1-9][0-9]{5}",
              maxLength: 6,
              title: "Enter a valid 6-digit Indian PIN code",
            },
          }}
          defaultValue={selected?.pin || ""}
          required
        />
        <TextField
          label="Order notes (optional)"
          name="notes"
          multiline
          rows={2}
          slotProps={{ htmlInput: { maxLength: 500 } }}
        />
        <Divider />
        <Stack spacing={0.5} sx={{ py: 1 }}>
          <Stack direction="row" sx={{ justifyContent: "space-between" }}>
            <Typography>Items</Typography>
            <Typography sx={{ fontWeight: 600 }}>{money(subtotal)}</Typography>
          </Stack>
          <Stack direction="row" sx={{ justifyContent: "space-between" }}>
            <Typography>Shipping</Typography>
            <Typography sx={{ fontWeight: 600 }}>
              {config.shippingPaise ? money(config.shippingPaise) : "Free"}
            </Typography>
          </Stack>
          <Stack direction="row" sx={{ justifyContent: "space-between" }}>
            <Typography variant="h6">Estimated total</Typography>
            <Typography variant="h6">
              {money(subtotal + config.shippingPaise)}
            </Typography>
          </Stack>
        </Stack>
        <Divider />
        <Typography variant="h6">Pay via WhatsApp</Typography>
        <Typography variant="body2" color="text.secondary">
          No online payment is collected. We will contact you to confirm the
          order and share payment instructions.
        </Typography>
        {status && <Alert severity="error">{status}</Alert>}
        <Button
          variant="contained"
          size="large"
          type="submit"
          disabled={pending}
        >
          {pending ? "Placing order…" : "Place order →"}
        </Button>
      </Stack>
    </Container>
  );
}
createRoot(document.getElementById("root")!).render(
  <ThemeProvider theme={theme}>
    <CssBaseline />
    <App />
  </ThemeProvider>,
);

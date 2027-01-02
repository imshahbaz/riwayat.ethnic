import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  Container,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  ListSubheader,
  MenuItem,
  Paper,
  Select,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { api, json, money } from "../lib/api";
import {
  indianStates,
  indianUnionTerritories,
} from "../../server/lib/india-regions.js";


export type Customer = {
  name: string;
  email: string;
  avatar?: string;
  customerNumber?: number;
};

export type SavedAddress = {
  _id: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pin: string;
  isDefault: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
};

type CustomerOrder = {
  orderId: string;
  orderNumber?: number;
  status: string;
  tracking?: string;
  courierName?: string;
  trackingId?: string;
  createdAt: string;
  updatedAt: string;
  lines: {
    name: string;
    size: string;
    quantity: number;
    unitPricePaise: number;
    image?: string;
  }[];
  subtotalPaise: number;
  shippingPaise: number;
  totalPaise: number;
};

type Verification = {
  verificationRequired: true;
  email: string;
  expiresIn: number;
  resendIn: number;
  demoOtp: boolean;
};

type AuthResult = { customer: Customer } | Verification;

type OrdersPage = { orders: CustomerOrder[]; page: number; hasMore: boolean };
const stateLabels: Record<string, string> = {
  pending_payment: "Awaiting payment",
  confirmed: "Payment confirmed",
  shipped: "Shipped",
  completed: "Delivered",
  cancelled: "Cancelled",
};
const steps = ["pending_payment", "confirmed", "shipped", "completed"];
const date = (s: string) =>
  new Date(s).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export function Account({
  customer,
  onChange,
  returnToCheckout = false,
  googleClientId,
}: {
  customer: Customer | null | undefined;
  onChange: (c: Customer | null) => void;
  returnToCheckout?: boolean;
  googleClientId?: string;
}) {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [verification, setVerification] = useState<Verification | null>(null),
    [code, setCode] = useState(""),
    [resendAt, setResendAt] = useState(0),
    [expiresAt, setExpiresAt] = useState(0),
    [now, setNow] = useState(Date.now());
  const googleRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!googleClientId || customer || verification) return;
    let cancelled = false;
    const init = () => {
      const g = (
        window as unknown as {
          google?: {
            accounts?: {
              id?: {
                initialize: (c: unknown) => void;
                renderButton: (el: HTMLElement, o: unknown) => void;
              };
            };
          };
        }
      ).google?.accounts?.id;
      if (!g || !googleRef.current) return false;
      g.initialize({
        client_id: googleClientId,
        callback: async (res: { credential?: string }) => {
          if (!res.credential || cancelled) return;
          setBusy(true);
          setError("");
          try {
            const r = await api<{ customer: Customer }>(
              "/customer/google",
              json("POST", { credential: res.credential }),
            );
            if (!cancelled) signedIn(r.customer);
          } catch (e) {
            if (!cancelled) setError((e as Error).message);
          } finally {
            if (!cancelled) setBusy(false);
          }
        },
      });
      googleRef.current.innerHTML = "";
      g.renderButton(googleRef.current, {
        theme: "filled_black",
        shape: "rectangular",
        size: "large",
        width: Math.min(400, googleRef.current.clientWidth || 360),
        text: "continue_with",
      });
      return true;
    };
    if (!init()) {
      const t = setInterval(() => {
        if (init()) clearInterval(t);
      }, 250);
      return () => {
        cancelled = true;
        clearInterval(t);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [googleClientId, customer, verification]);
  function showVerification(v: Verification) {
    const time = Date.now();
    setVerification(v);
    setCode("");
    setNow(time);
    setResendAt(time + v.resendIn * 1000);
    setExpiresAt(time + v.expiresIn * 1000);
  }
  useEffect(() => {
    if (customer !== null) return;
    let active = true;
    api<{ verification: Verification | null }>("/customer/verification")
      .then((r) => {
        if (active && r.verification) showVerification(r.verification);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [customer]);
  useEffect(() => {
    if (!verification) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [verification]);
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000)),
    expiresSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  function signedIn(c: Customer) {
    setVerification(null);
    setCode("");
    onChange(c);
    if (returnToCheckout) location.hash = "/checkout";
  }
  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { customer: c } = await api<{ customer: Customer }>(
        "/customer/verification/verify",
        json("POST", { code }),
      );
      signedIn(c);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function resend() {
    setBusy(true);
    setError("");
    try {
      showVerification(
        await api<Verification>(
          "/customer/verification/resend",
          json("POST", {}),
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancelVerification() {
    setBusy(true);
    setError("");
    try {
      await api("/customer/verification/cancel", json("POST", {}));
      setVerification(null);
      setCode("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<AuthResult>(
        "/customer/" + (register ? "register" : "login"),
        json("POST", Object.fromEntries(new FormData(e.currentTarget))),
      );
      if ("verificationRequired" in result) showVerification(result);
      else signedIn(result.customer);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await api("/customer/logout", json("POST", {}));
      onChange(null);
      setRegister(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (customer === undefined)
    return (
      <Container maxWidth="md" sx={{ py: 8, textAlign: "center" }}>
        <Typography color="text.secondary">Checking your session…</Typography>
      </Container>
    );
  return (
    <Container maxWidth={customer ? "md" : "sm"} sx={{ py: { xs: 4, md: 7 } }}>
      <Typography
        variant="overline"
        color="secondary.main"
        sx={{ fontWeight: 700, letterSpacing: 2.4 }}
      >
        RIWAYAT ACCOUNT
      </Typography>
      <Typography variant="h3" sx={{ mt: 0.5, mb: 3 }}>
        {returnToCheckout ? "Sign in to checkout" : "My account"}
      </Typography>
      {customer ? (
        <Stack spacing={3}>
          <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 } }}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2.5}
              sx={{
                justifyContent: "space-between",
                alignItems: { sm: "center" },
              }}
            >
              <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
                <Avatar
                  src={customer.avatar || undefined}
                  sx={{
                    width: 56,
                    height: 56,
                    bgcolor: "primary.main",
                    color: "#f4e8ce",
                    fontFamily: "Georgia, serif",
                    fontSize: 22,
                  }}
                >
                  {customer.name?.[0]?.toUpperCase() || "R"}
                </Avatar>
                <Box>
                  <Typography variant="h5">{customer.name}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {customer.email}
                  </Typography>
                </Box>
              </Stack>
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ flexWrap: "wrap" }}
              >
                <Button variant="contained" href="#/orders">
                  My orders →
                </Button>
                {returnToCheckout && (
                  <Button variant="outlined" href="#/checkout">
                    Back to checkout
                  </Button>
                )}
                <Button
                  variant="outlined"
                  color="inherit"
                  type="button"
                  disabled={busy}
                  onClick={logout}
                >
                  {busy ? "Signing out…" : "Sign out"}
                </Button>
              </Stack>
            </Stack>
            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}
          </Paper>
          <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 } }}>
            <SavedAddresses defaultName={customer.name} />
          </Paper>
        </Stack>
      ) : verification ? (
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 3, sm: 5 },
            mb: 3,
            borderTop: "3px solid",
            borderTopColor: "secondary.main",
          }}
        >
          <Typography variant="h5" gutterBottom>
            Verify your email
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Enter the 6-digit code sent to <strong>{verification.email}</strong>
            .
          </Typography>
          {verification.demoOtp && (
            <Alert severity="info" sx={{ mb: 2 }}>
              Demo verification code: <strong>123456</strong>. No email is sent.
            </Alert>
          )}
          <Stack component="form" spacing={2} onSubmit={verify}>
            <TextField
              label="Verification code"
              autoFocus
              autoComplete="one-time-code"
              slotProps={{
                htmlInput: {
                  inputMode: "numeric",
                  pattern: "[0-9]{6}",
                  maxLength: 6,
                  style: {
                    fontSize: "1.4rem",
                    letterSpacing: "0.4em",
                    textAlign: "center",
                  },
                },
              }}
              required
              value={code}
              onChange={(e) =>
                setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
              }
              placeholder="000000"
            />
            <Typography variant="caption" color="text.secondary">
              {expiresSeconds
                ? "Code expires in " +
                  Math.floor(expiresSeconds / 60) +
                  ":" +
                  String(expiresSeconds % 60).padStart(2, "0")
                : "Code expired. Request a new one."}
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
            <Button
              variant="contained"
              size="large"
              type="submit"
              disabled={busy || code.length !== 6 || !expiresSeconds}
            >
              {busy ? "Please wait…" : "Verify email →"}
            </Button>
          </Stack>
          <Stack direction="row" spacing={1.5} sx={{ mt: 2.5 }}>
            <Button
              variant="outlined"
              size="small"
              type="button"
              disabled={busy || resendSeconds > 0}
              onClick={resend}
            >
              {resendSeconds
                ? "Resend code in " + resendSeconds + "s"
                : "Resend code"}
            </Button>
            <Button
              variant="text"
              size="small"
              type="button"
              disabled={busy}
              onClick={cancelVerification}
            >
              Use a different email
            </Button>
          </Stack>
        </Paper>
      ) : (
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 3, sm: 5 },
            mb: 3,
            borderTop: "3px solid",
            borderTopColor: "secondary.main",
          }}
        >
          <Tabs
            variant="fullWidth"
            value={register ? 1 : 0}
            onChange={(_, v) => {
              setRegister(v === 1);
              setError("");
            }}
            sx={{ mb: 3, borderBottom: 1, borderColor: "divider" }}
          >
            <Tab label="Sign in" disabled={busy} />
            <Tab label="Create account" disabled={busy} />
          </Tabs>
          {googleClientId && (
            <>
              <Box
                ref={googleRef}
                sx={{ display: "flex", justifyContent: "center" }}
              />
              <Divider sx={{ my: 3 }}>or</Divider>
            </>
          )}
          <Stack
            component="form"
            spacing={2.25}
            onSubmit={submit}
            key={String(register)}
          >
            <Box>
              <Typography variant="h5" gutterBottom>
                {register ? "Create your account" : "Welcome back"}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {register
                  ? "Create an account for faster checkout and order tracking."
                  : "Access your orders, delivery updates and saved addresses."}
              </Typography>
            </Box>
            {register && (
              <TextField
                label="Full name"
                name="name"
                autoComplete="name"
                required
                slotProps={{ htmlInput: { minLength: 2, maxLength: 100 } }}
              />
            )}
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="username"
              slotProps={{ htmlInput: { maxLength: 180 } }}
              required
            />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete={register ? "new-password" : "current-password"}
              slotProps={{
                htmlInput: { minLength: register ? 8 : 1, maxLength: 128 },
              }}
              required
            />
            {register && (
              <Typography variant="caption" color="text.secondary">
                Choose a unique password with at least 8 characters.
              </Typography>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Button
              variant="contained"
              size="large"
              type="submit"
              disabled={busy}
              sx={{ height: 40 }}
            >
              {busy
                ? "Please wait…"
                : register
                  ? "Create account →"
                  : "Sign in →"}
            </Button>
          </Stack>
          {returnToCheckout && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mt: 2.5, textAlign: "center" }}
            >
              A verified account is required to place an order.{" "}
              <a href="#/bag">Back to your bag</a>
            </Typography>
          )}
        </Paper>
      )}
    </Container>
  );
}

function OrderDetails({
  order: o,
  whatsapp,
}: {
  order: CustomerOrder;
  whatsapp: string;
}) {
  const stage = steps.indexOf(o.status);
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 } }}>
      <Stack
        direction="row"
        sx={{
          mb: 2,
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
        spacing={2}
      >
        <Box>
          <Typography variant="h5">Order details</Typography>
          <Typography variant="caption" color="text.secondary">
            Placed on {date(o.createdAt)}
          </Typography>
        </Box>
        <Chip
          label={stateLabels[o.status] || o.status}
          color={
            o.status === "completed"
              ? "success"
              : o.status === "cancelled"
                ? "error"
                : "default"
          }
          size="small"
        />
      </Stack>
      <Typography variant="body2" sx={{ mb: 2 }}>
        Reference:{" "}
        <strong>
          {o.orderNumber
            ? "#" + o.orderNumber + " (" + o.orderId + ")"
            : o.orderId}
        </strong>
      </Typography>
      {o.status === "cancelled" ? (
        <Alert severity="warning" sx={{ mb: 2 }}>
          This order has been cancelled. Contact Riwayat if you need help.
        </Alert>
      ) : (
        <Stepper activeStep={stage} alternativeLabel sx={{ my: 3 }}>
          {steps.map((step) => (
            <Step key={step}>
              <StepLabel>{stateLabels[step]}</StepLabel>
            </Step>
          ))}
        </Stepper>
      )}
      {o.status === "pending_payment" && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          We will confirm availability and send payment instructions on
          WhatsApp.
        </Typography>
      )}
      {(o.status === "shipped" || o.status === "completed") &&
      (o.courierName || o.trackingId) ? (
        <Alert severity="info" sx={{ mb: 2 }}>
          <strong>Shipping details</strong>
          {o.courierName && <div>Courier: {o.courierName}</div>}
          {o.trackingId && <div>Tracking ID: {o.trackingId}</div>}
        </Alert>
      ) : (
        o.tracking && (
          <Alert severity="info" sx={{ mb: 2 }}>
            <strong>Courier / tracking</strong>
            <div>{o.tracking}</div>
          </Alert>
        )
      )}
      <Stack divider={<Divider />} spacing={1.5} sx={{ my: 2 }}>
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
                alt=""
                loading="lazy"
                sx={{ width: 50, height: 65, objectFit: "cover" }}
              />
            )}
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {l.name}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Size {l.size} · Qty {l.quantity}
              </Typography>
            </Box>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {money(l.unitPricePaise * l.quantity)}
            </Typography>
          </Stack>
        ))}
      </Stack>
      <Divider sx={{ my: 2 }} />
      <Stack spacing={0.5} sx={{ mb: 2 }}>
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <Typography variant="body2">Subtotal</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {money(o.subtotalPaise)}
          </Typography>
        </Stack>
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <Typography variant="body2">Shipping</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {o.shippingPaise ? money(o.shippingPaise) : "Free"}
          </Typography>
        </Stack>
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            Total
          </Typography>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
            {money(o.totalPaise)}
          </Typography>
        </Stack>
      </Stack>
      {whatsapp && (
        <Button
          variant="contained"
          target="_blank"
          rel="noreferrer"
          href={
            "https://wa.me/" +
            whatsapp +
            "?text=" +
            encodeURIComponent(
              "Hi Riwayat, I need help with order " + o.orderId + ".",
            )
          }
        >
          Contact on WhatsApp ↗
        </Button>
      )}
    </Paper>
  );
}

export function MyOrders({
  customer,
  reference,
  whatsapp,
}: {
  customer: Customer | null | undefined;
  reference: string;
  whatsapp: string;
}) {
  const [orders, setOrders] = useState<OrdersPage | null>(null),
    [detail, setDetail] = useState<CustomerOrder | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!customer) return;
    let active = true;
    setLoading(true);
    setError("");
    setOrders(null);
    setDetail(null);
    const request = reference
      ? api<CustomerOrder>(
          "/customer/orders/" + encodeURIComponent(reference),
        ).then((o) => {
          if (active) setDetail(o);
        })
      : api<OrdersPage>("/customer/orders?page=" + page).then((o) => {
          if (active) setOrders(o);
        });
    request
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [customer, reference, page, refresh]);
  return (
    <Container maxWidth="md" sx={{ py: 6 }}>
      <Stack
        direction="row"
        sx={{ mb: 3, alignItems: "baseline", justifyContent: "space-between" }}
      >
        <Typography variant="h3">
          {reference ? "Track order" : "My orders"}
        </Typography>
        {reference && (
          <Button variant="text" href="#/orders">
            ← All orders
          </Button>
        )}
      </Stack>
      {customer === undefined ? (
        <Typography color="text.secondary">Checking your session…</Typography>
      ) : customer ? (
        <>
          <Stack
            direction="row"
            sx={{
              mb: 2.5,
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Button variant="text" href="#/account">
              My account
            </Button>
            <Button
              variant="outlined"
              size="small"
              onClick={() => setRefresh((r) => r + 1)}
              disabled={loading}
            >
              Refresh
            </Button>
          </Stack>
          {loading && (
            <Typography color="text.secondary">Loading orders…</Typography>
          )}
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error} <a href="#/account">My account</a>
            </Alert>
          )}
          {detail && <OrderDetails order={detail} whatsapp={whatsapp} />}
          {orders && (
            <Stack spacing={1.5}>
              {!orders.orders.length ? (
                <Paper variant="outlined" sx={{ p: 5, textAlign: "center" }}>
                  <Typography variant="h6" gutterBottom>
                    No account orders yet
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 2 }}
                  >
                    Your account orders will appear here.
                  </Typography>
                  <Button variant="contained" href="#/shop">
                    Explore collections
                  </Button>
                </Paper>
              ) : (
                orders.orders.map((o) => (
                  <Card
                    key={o.orderId}
                    component="a"
                    href={"#/orders/" + o.orderId}
                    sx={{
                      p: 2.5,
                      textDecoration: "none",
                      color: "inherit",
                      "&:hover": { borderColor: "secondary.main" },
                    }}
                  >
                    <Stack
                      direction="row"
                      sx={{
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                      spacing={2}
                    >
                      <Box>
                        <Typography
                          variant="subtitle1"
                          sx={{ fontWeight: 600 }}
                        >
                          {o.lines[0]?.name || "Order"}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ mb: 1, display: "block" }}
                        >
                          {date(o.createdAt)} ·{" "}
                          {o.lines.reduce((total, l) => total + l.quantity, 0)}{" "}
                          item(s)
                        </Typography>
                        <Chip
                          label={stateLabels[o.status] || o.status}
                          size="small"
                        />
                      </Box>
                      <Box sx={{ textAlign: "right" }}>
                        <Typography
                          variant="subtitle1"
                          sx={{ fontWeight: 600 }}
                        >
                          {money(o.totalPaise)}
                        </Typography>
                        <Typography variant="caption" color="secondary.main">
                          View order →
                        </Typography>
                      </Box>
                    </Stack>
                  </Card>
                ))
              )}
              {(page > 1 || orders.hasMore) && (
                <Stack
                  direction="row"
                  spacing={2}
                  sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}
                >
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Typography variant="body2">Page {page}</Typography>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={!orders.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </Stack>
              )}
            </Stack>
          )}
        </>
      ) : (
        <Paper variant="outlined" sx={{ p: 4 }}>
          <Typography variant="h5" gutterBottom>
            Order history
          </Typography>
          <Typography variant="body2" sx={{ mb: 2 }}>
            Sign in to view the orders placed with your account.
          </Typography>
          <Button variant="contained" href="#/account">
            Sign in / Create account →
          </Button>
        </Paper>
      )}
    </Container>
  );
}

function SavedAddresses({ defaultName }: { defaultName: string }) {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<SavedAddress | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setLoading(true);
    try {
      const r = await api<{ addresses: SavedAddress[] }>("/customer/addresses");
      setAddresses(r.addresses);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const fd = new FormData(e.currentTarget);
    const body = {
      name: String(fd.get("name") || ""),
      phone: String(fd.get("phone") || ""),
      address: String(fd.get("address") || ""),
      city: String(fd.get("city") || ""),
      state: String(fd.get("state") || ""),
      pin: String(fd.get("pin") || ""),
      isDefault: fd.get("isDefault") === "on",
      ...(editing ? { version: editing.version } : {}),
    };
    try {
      if (editing)
        await api("/customer/addresses/" + editing._id, json("PUT", body));
      else await api("/customer/addresses", json("POST", body));
      setEditing(null);
      setAdding(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function setDefault(id: string) {
    setBusy(true);
    setError("");
    try {
      await api("/customer/addresses/" + id + "/default", json("POST", {}));
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    setError("");
    try {
      await api("/customer/addresses/" + id, { method: "DELETE" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Box sx={{ mt: 3, pt: 3, borderTop: 1, borderColor: "divider" }}>
      <Stack
        direction="row"
        sx={{ mb: 2, alignItems: "center", justifyContent: "space-between" }}
      >
        <Typography variant="h6">Saved addresses</Typography>
        {!adding && !editing && (
          <Button
            variant="outlined"
            size="small"
            type="button"
            onClick={() => {
              setAdding(true);
              setError("");
            }}
          >
            + Add address
          </Button>
        )}
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {(adding || editing) && (
        <Stack
          key={editing ? editing._id : "new"}
          component="form"
          spacing={2}
          sx={{ mb: 2 }}
          onSubmit={save}
        >
          <TextField
            label="Full name"
            name="name"
            defaultValue={editing?.name || defaultName}
            required
            slotProps={{ htmlInput: { minLength: 2, maxLength: 100 } }}
          />
          <TextField
            label="WhatsApp number (+91)"
            name="phone"
            slotProps={{
              htmlInput: { inputMode: "numeric", pattern: "[6-9][0-9]{9}" },
            }}
            defaultValue={editing?.phone || ""}
            placeholder="10-digit mobile number"
            required
          />
          <TextField
            label="Complete address"
            name="address"
            multiline
            rows={2}
            defaultValue={editing?.address || ""}
            required
            slotProps={{ htmlInput: { minLength: 8, maxLength: 250 } }}
          />
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
            <TextField
              label="City"
              name="city"
              fullWidth
              defaultValue={editing?.city || ""}
              required
              slotProps={{ htmlInput: { minLength: 2, maxLength: 80 } }}
            />
            <FormControl fullWidth required>
              <InputLabel>State / Union territory</InputLabel>
              <Select
                label="State / Union territory"
                name="state"
                defaultValue={editing?.state || ""}
              >
                <ListSubheader>States</ListSubheader>
                {indianStates.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
                  </MenuItem>
                ))}
                <ListSubheader>Union territories</ListSubheader>
                {indianUnionTerritories.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s}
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
            defaultValue={editing?.pin || ""}
            required
          />
          <FormControlLabel
            control={
              <Checkbox
                name="isDefault"
                defaultChecked={
                  editing ? editing.isDefault : addresses.length === 0
                }
              />
            }
            label="Set as default address"
          />
          <Stack direction="row" spacing={1.5}>
            <Button variant="contained" type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save address"}
            </Button>
            <Button
              variant="outlined"
              color="inherit"
              type="button"
              disabled={busy}
              onClick={() => {
                setAdding(false);
                setEditing(null);
                setError("");
              }}
            >
              Cancel
            </Button>
          </Stack>
        </Stack>
      )}
      {loading ? (
        <Typography variant="body2" color="text.secondary">
          Loading saved addresses…
        </Typography>
      ) : !addresses.length && !adding ? (
        <Typography variant="body2" color="text.secondary">
          No saved addresses yet. Addresses used at checkout are saved here
          automatically.
        </Typography>
      ) : (
        <Stack spacing={1.5}>
          {addresses.map((a) => (
            <Card key={a._id} sx={{ p: 2 }}>
              <Stack
                direction="row"
                spacing={1}
                sx={{ mb: 0.5, alignItems: "center" }}
              >
                <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                  {a.name}
                </Typography>
                {a.isDefault && (
                  <Chip label="Default" size="small" color="secondary" />
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                {a.phone}
              </Typography>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mb: 1.5 }}
              >
                {a.address}, {a.city}, {a.state} {a.pin}
              </Typography>
              <Stack direction="row" spacing={1}>
                {!a.isDefault && (
                  <Button
                    size="small"
                    variant="outlined"
                    type="button"
                    disabled={busy}
                    onClick={() => setDefault(a._id)}
                  >
                    Set default
                  </Button>
                )}
                <Button
                  size="small"
                  variant="outlined"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(a);
                    setAdding(false);
                    setError("");
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="error"
                  type="button"
                  disabled={busy}
                  onClick={() => remove(a._id)}
                >
                  Delete
                </Button>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Box>
  );
}

import React, { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  FormControlLabel,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { api, json } from "../lib/api";
import { ImageUpload } from "../components/image-upload";


export type Category = {
  _id: string;
  name: string;
  slug: string;
  description: string;
  image: string;
  active: boolean;
  displayOrder: number;
  version?: number;
};
const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function CategoryForm({
  category,
  onSaved,
  onCancel,
}: {
  category: Category | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(category?.name || ""),
    [slug, setSlug] = useState(category?.slug || ""),
    [slugEdited, setSlugEdited] = useState(!!category),
    [image, setImage] = useState(category?.image || ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [imageBlocked, setImageBlocked] = useState(false);
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (imageBlocked || busy) return;
    setError("");
    setBusy(true);
    const data = new FormData(e.currentTarget);
    const body = {
      name,
      slug,
      description: String(data.get("description") || ""),
      image: image.trim(),
      active: data.get("active") === "on",
      displayOrder: Number(data.get("displayOrder")),
      version: category?.version,
    };
    try {
      await api(
        category ? "/admin/categories/" + category._id : "/admin/categories",
        json(category ? "PUT" : "POST", body),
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
          {category ? "Edit category" : "New category"}
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label="Name"
            fullWidth
            value={name}
            required
            slotProps={{ htmlInput: { maxLength: 100, minLength: 2 } }}
            onChange={(e) => {
              setName(e.target.value);
              if (!slugEdited) setSlug(slugify(e.target.value));
            }}
          />
          <TextField
            label="URL slug"
            fullWidth
            value={slug}
            required
            slotProps={{
              htmlInput: { maxLength: 80, pattern: "[a-z0-9]+(-[a-z0-9]+)*" },
            }}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value);
            }}
          />
        </Stack>
        <Typography variant="caption" color="text.secondary">
          Storefront URL: /#/shop/{slug || "your-category"}
        </Typography>
        {category && (
          <Typography variant="caption" color="text.secondary">
            Changing the slug changes the collection URL, but keeps all assigned
            products.
          </Typography>
        )}
        <TextField
          label="Description"
          name="description"
          multiline
          rows={3}
          slotProps={{ htmlInput: { maxLength: 500 } }}
          defaultValue={category?.description || ""}
        />
        <ImageUpload
          label="Cover image"
          capacity={1}
          folder="categories"
          disabled={busy}
          onUploaded={setImage}
          onBlocked={setImageBlocked}
        />
        <TextField
          label="Or image URL"
          value={image}
          slotProps={{ htmlInput: { maxLength: 500 } }}
          placeholder="https://…"
          onChange={(e) => setImage(e.target.value)}
        />
        {image && (
          <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
            <Box
              component="img"
              src={image}
              alt="Category cover preview"
              sx={{ width: 120, height: 150, objectFit: "cover" }}
            />
            <Button
              variant="outlined"
              color="inherit"
              type="button"
              onClick={() => setImage("")}
            >
              Remove image
            </Button>
          </Stack>
        )}
        <TextField
          label="Display order"
          type="number"
          name="displayOrder"
          slotProps={{ htmlInput: { min: 0, max: 100000, step: 1 } }}
          required
          defaultValue={category?.displayOrder ?? 100}
          helperText="Lower numbers appear first."
        />
        <FormControlLabel
          control={
            <Checkbox name="active" defaultChecked={category?.active ?? true} />
          }
          label="Visible on storefront"
        />
        <Typography variant="caption" color="text.secondary">
          Inactive categories and their products are hidden from the storefront,
          but remain in administration.
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1.5}>
          <Button
            variant="contained"
            type="submit"
            disabled={busy || imageBlocked}
          >
            {busy ? "Please wait…" : "Save category"}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

export function CategoryAdmin({
  categories,
  products,
  onChange,
}: {
  categories: Category[];
  products: { category: string }[];
  onChange: () => void;
}) {
  const [editing, setEditing] = useState<Category | null>(null),
    [creating, setCreating] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const reset = () => {
    setEditing(null);
    setCreating(false);
  };
  const saved = () => {
    reset();
    setMessage("Category saved.");
    onChange();
  };
  async function remove(c: Category) {
    if (!window.confirm('Delete "' + c.name + '"? This cannot be undone.'))
      return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(
        "/admin/categories/" + c._id,
        json("DELETE", { version: c.version }),
      );
      if (editing?._id === c._id) reset();
      setMessage("Category deleted.");
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Box sx={{ maxWidth: 1000, mx: "auto", py: 4, px: 2 }}>
      <Stack
        direction="row"
        sx={{ mb: 3, alignItems: "center", justifyContent: "space-between" }}
      >
        <Typography variant="h4">Categories</Typography>
        <Button
          variant="contained"
          onClick={() => {
            setEditing(null);
            setCreating(true);
            setMessage("");
            setError("");
          }}
        >
          + Add category
        </Button>
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {message && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {message}
        </Alert>
      )}
      {creating && (
        <CategoryForm
          key="new"
          category={null}
          onCancel={reset}
          onSaved={saved}
        />
      )}
      <Stack spacing={2}>
        {categories.map((c) => {
          if (editing?._id === c._id)
            return (
              <CategoryForm
                key={c._id + ":" + c.version}
                category={editing}
                onCancel={reset}
                onSaved={saved}
              />
            );
          const count = products.filter((p) => p.category === c._id).length;
          return (
            <Card key={c._id} sx={{ p: 2 }}>
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={2}
                sx={{ alignItems: { sm: "center" } }}
              >
                {c.image ? (
                  <Box
                    component="img"
                    src={c.image}
                    alt={c.name}
                    sx={{
                      width: 90,
                      height: 110,
                      objectFit: "cover",
                      flexShrink: 0,
                    }}
                  />
                ) : (
                  <Box
                    sx={{
                      width: 90,
                      height: 110,
                      bgcolor: "#ece3d2",
                      display: "grid",
                      placeItems: "center",
                      color: "text.secondary",
                      fontSize: 12,
                      flexShrink: 0,
                    }}
                  >
                    No image
                  </Box>
                )}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="h6">{c.name}</Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: "block" }}
                  >
                    /{c.slug} · Order {c.displayOrder} · {count}{" "}
                    {count === 1 ? "product" : "products"}
                  </Typography>
                  {c.description && (
                    <Typography variant="body2" sx={{ my: 0.5 }}>
                      {c.description}
                    </Typography>
                  )}
                  <Typography
                    variant="caption"
                    sx={{
                      display: "inline-block",
                      bgcolor: "#e9dfca",
                      px: 1,
                      py: 0.25,
                      borderRadius: 1,
                    }}
                  >
                    {c.active ? "Active" : "Inactive"}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={busy}
                    onClick={() => {
                      setEditing(c);
                      setCreating(false);
                      setError("");
                      setMessage("");
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    color="error"
                    disabled={busy || count > 0}
                    title={
                      count
                        ? "Move products to another category first"
                        : "Delete category"
                    }
                    onClick={() => remove(c)}
                  >
                    Delete
                  </Button>
                </Stack>
              </Stack>
            </Card>
          );
        })}
      </Stack>
      {!categories.length && (
        <Paper variant="outlined" sx={{ p: 4, textAlign: "center" }}>
          <Typography color="text.secondary">
            No categories yet. Add your first category.
          </Typography>
        </Paper>
      )}
    </Box>
  );
}

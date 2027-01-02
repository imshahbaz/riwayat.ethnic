import React, { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Paper, Stack, Typography } from "@mui/material";
import { api } from "../lib/api";
import {
  optimizeImage,
  formatBytes,
  TARGET_BYTES,
  type OptimizedImage,
} from "../lib/image-compression.js";


type PendingImage = OptimizedImage & { id: number; preview: string };

type UploadedImage = OptimizedImage & { url: string; id: number };
export function ImageUpload({
  label,
  capacity,
  multiple,
  disabled,
  folder = "products",
  onUploaded,
  onBlocked,
}: {
  label: string;
  capacity: number;
  multiple?: boolean;
  disabled?: boolean;
  folder?: "products" | "categories";
  onUploaded: (url: string) => void;
  onBlocked: (blocked: boolean) => void;
}) {
  const [pending, setPending] = useState<PendingImage[]>([]),
    [completed, setCompleted] = useState<UploadedImage[]>([]),
    [errors, setErrors] = useState<string[]>([]),
    [working, setWorking] = useState("");
  const previews = useRef(new Set<string>()),
    nextId = useRef(0),
    mounted = useRef(true),
    locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const url of previews.current) URL.revokeObjectURL(url);
      previews.current.clear();
    };
  }, []);
  function release(url: string) {
    URL.revokeObjectURL(url);
    previews.current.delete(url);
  }
  async function select(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length || locked.current) return;
    const available = Math.max(0, capacity - pending.length),
      selected = files.slice(0, available);
    const notices =
      files.length > available
        ? [
            "Only " +
              available +
              " more image(s) can be added. Extra selections were skipped.",
          ]
        : [];
    if (!selected.length) {
      setErrors(notices);
      return;
    }
    setErrors(notices);
    locked.current = true;
    onBlocked(true);
    const additions: PendingImage[] = [];
    try {
      for (const [index, file] of selected.entries()) {
        if (!mounted.current) return;
        setWorking(
          "Optimizing " + (index + 1) + " of " + selected.length + "…",
        );
        try {
          const result = await optimizeImage(file);
          if (!mounted.current) return;
          const preview = URL.createObjectURL(result.blob);
          previews.current.add(preview);
          additions.push({ ...result, id: nextId.current++, preview });
        } catch (e) {
          notices.push(file.name + ": " + (e as Error).message);
        }
      }
      if (mounted.current) {
        setPending((old) => [...old, ...additions]);
        setErrors([...notices]);
      }
    } finally {
      locked.current = false;
      if (mounted.current) {
        setWorking("");
        onBlocked(pending.length + additions.length > 0);
      }
    }
  }
  function discard(item: PendingImage) {
    release(item.preview);
    const rest = pending.filter((p) => p.id !== item.id);
    setPending(rest);
    onBlocked(rest.length > 0);
  }
  async function upload() {
    if (locked.current || !pending.length) return;
    locked.current = true;
    onBlocked(true);
    setErrors([]);
    const remaining = [...pending],
      notices: string[] = [];
    try {
      for (const [index, item] of pending.entries()) {
        if (!mounted.current) return;
        setWorking("Uploading " + (index + 1) + " of " + pending.length + "…");
        try {
          const result = await api<{ url: string }>(
            "/admin/uploads?folder=" + folder,
            {
              method: "POST",
              headers: { "Content-Type": "image/webp" },
              body: item.blob,
            },
          );
          if (!mounted.current) return;
          onUploaded(result.url);
          release(item.preview);
          remaining.splice(
            remaining.findIndex((p) => p.id === item.id),
            1,
          );
          setPending([...remaining]);
          setCompleted((old) => [...old, { ...item, url: result.url }]);
        } catch (e) {
          notices.push(
            item.name +
              ": " +
              (e as Error).message +
              " — retry or remove this image.",
          );
        }
      }
    } finally {
      locked.current = false;
      if (mounted.current) {
        setErrors(notices);
        setWorking("");
        onBlocked(remaining.length > 0);
      }
    }
  }
  const stats = (im: OptimizedImage) => {
    const percent = Math.round(
      (1 - im.compressedBytes / im.originalBytes) * 100,
    );
    return (
      <>
        <p className="muted">
          {im.originalWidth} × {im.originalHeight} → {im.width} × {im.height} px
        </p>
        <p>
          <strong>{formatBytes(im.originalBytes)}</strong> →{" "}
          <strong>{formatBytes(im.compressedBytes)} WebP</strong>
        </p>
        <p className={percent > 0 ? "image-savings" : "muted"}>
          {percent > 0
            ? percent + "% smaller"
            : percent < 0
              ? -percent + "% larger (WebP conversion)"
              : "Same size"}
          {im.compressedBytes > TARGET_BYTES ? " · Above 400 KB target" : ""}
        </p>
      </>
    );
  };
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        <Box>
          <Button
            variant="outlined"
            component="label"
            disabled={disabled || !!working || capacity <= pending.length}
          >
            Choose image(s)
            <input
              hidden
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple={multiple}
              onChange={select}
            />
          </Button>
        </Box>
        <Typography variant="caption" color="text.secondary">
          JPEG, PNG or WebP up to 20 MB each. Images are resized and compressed
          in your browser; only the optimized WebP is uploaded.
        </Typography>
        {working && <Alert severity="info">{working}</Alert>}
        {pending.length > 0 && (
          <Stack spacing={1}>
            {pending.map((im) => (
              <Stack
                key={im.id}
                direction="row"
                spacing={1.5}
                sx={{
                  alignItems: "center",
                  pt: 1,
                  borderTop: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Box
                  component="img"
                  src={im.preview}
                  alt={"Optimized preview of " + im.name}
                  sx={{
                    width: 76,
                    height: 100,
                    objectFit: "contain",
                    bgcolor: "#f1e9dc",
                    flexShrink: 0,
                  }}
                />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                    {im.name}
                  </Typography>
                  {stats(im)}
                  <Button
                    size="small"
                    color="inherit"
                    disabled={!!working || disabled}
                    onClick={() => discard(im)}
                  >
                    Remove
                  </Button>
                </Box>
              </Stack>
            ))}
            <Box>
              <Button
                variant="contained"
                type="button"
                disabled={!!working || disabled}
                onClick={upload}
              >
                Upload optimized{" "}
                {pending.length === 1 ? "image" : pending.length + " images"}
              </Button>
            </Box>
          </Stack>
        )}
        {errors.length > 0 && (
          <Alert severity="error">
            {errors.map((e, i) => (
              <div key={i}>{e}</div>
            ))}
          </Alert>
        )}
        {completed.length > 0 && (
          <Typography variant="caption" color="success.main">
            Uploaded {completed.length} optimized image(s).
          </Typography>
        )}
      </Stack>
    </Paper>
  );
}

import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    primary: { main: "#25211d" },
    secondary: { main: "#98712d" },
    background: { default: "#f8f5ef", paper: "#fffdf8" },
    text: { primary: "#25211d", secondary: "#746e63" },
  },
  shape: { borderRadius: 2 },
  typography: {
    fontFamily: "Arial, Helvetica, sans-serif",
    h1: {
      fontFamily: "Georgia, 'Times New Roman', serif",
      fontWeight: 400,
      letterSpacing: "-0.03em",
    },
    h2: {
      fontFamily: "Georgia, 'Times New Roman', serif",
      fontWeight: 400,
      letterSpacing: "-0.025em",
    },
    h3: { fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 400 },
    button: { textTransform: "none", fontWeight: 600 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { borderRadius: 2 } },
    },
    MuiPaper: {
      styleOverrides: { root: { borderRadius: 2 } },
    },
    MuiCard: {
      defaultProps: { variant: "outlined" },
      styleOverrides: {
        root: { borderColor: "#ded6c7", backgroundColor: "#fffdf8" },
      },
    },
  },
});

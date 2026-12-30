import PublishVisual from './PublishVisual.jsx';
import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";
import "./presets/atlantis-studio-theme.css";

createRoot(document.getElementById("root")).render(<React.StrictMode>{new URLSearchParams(location.search).get('workspace')==='publish-visual'?<PublishVisual/>:<App />}</React.StrictMode>);


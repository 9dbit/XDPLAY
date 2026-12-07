import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import {ProjectHub} from "./ProjectHub.jsx";
import {getProject,isEditable} from "./projectRegistry.js";
import "./styles.css";
import "./presets/atlantis-studio-theme.css";
import "./project-manager.css";

const params=new URLSearchParams(location.search),requested=params.get("game")||"";
const open=params.get("view")!=="projects"&&isEditable(getProject(requested));
createRoot(document.getElementById("root")).render(<React.StrictMode>{open?<App/>:<ProjectHub requested={requested&&!isEditable(getProject(requested))?requested:""}/>}</React.StrictMode>);

import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.jsx';
import StudioEditor from './StudioEditor.jsx';
import './styles.css';
import './presets/atlantis-studio-theme.css';
const q=new URLSearchParams(location.search),game=q.get('game');
const native=q.get('workspace')==='native-layout'||(game&&game!=='empire-of-atlantis'&&game!=='cyber-punk');
createRoot(document.getElementById('root')).render(<React.StrictMode>{native?<StudioEditor/>:<App/>}</React.StrictMode>);

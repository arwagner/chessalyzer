import "./style.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { browserNavigation } from "./navigation.tsx";
import { Site } from "./Site.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
	<StrictMode>
		{/* Wrapped because fetch called as a method of another object, like props.fetchFn(...), throws "Illegal invocation". */}
		<Site
			fetchFn={(url, init) => fetch(url, init)}
			navigation={browserNavigation(window)}
			confirm={(message) => window.confirm(message)}
		/>
	</StrictMode>,
);

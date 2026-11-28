import { useState } from "react";
import { createRoot } from "react-dom/client";
function Controlled() {
  const [v, setV] = useState("");
  window.__reactValue = v;
  return <label>Kommentar React <input id="react-input" type="text" value={v} onChange={(e) => setV(e.target.value)} /></label>;
}
createRoot(document.getElementById("react-root")).render(<Controlled />);

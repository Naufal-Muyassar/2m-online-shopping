import { Link } from "react-router-dom";
import { IconBot } from "../../components/Icons";

/** Opens the assistant from any page. Guests land on login first (the assistant needs an account). */
export function AssistantFab() {
  return (
    <Link to="/asisten" className="assistant-fab animate-rise" aria-label="Tanya asisten 2M">
      <span className="assistant-fab-bot" aria-hidden="true">
        <IconBot />
      </span>
      <span className="assistant-fab-label">Tanya asisten</span>
    </Link>
  );
}

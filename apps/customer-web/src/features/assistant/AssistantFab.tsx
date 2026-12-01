import { Link } from "react-router-dom";
import { IconChat } from "../../components/Icons";

/** Opens the assistant from any page. Guests land on login first (the assistant needs an account). */
export function AssistantFab() {
  return (
    <Link to="/asisten" className="assistant-fab animate-rise" aria-label="Tanya asisten 2M">
      <IconChat />
      <span className="assistant-fab-label">Tanya asisten</span>
    </Link>
  );
}

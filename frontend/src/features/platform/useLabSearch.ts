import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

const LABS_PATH = "/platform/tenants";
/** Long enough that a name is searched once, not letter by letter. */
const SEARCH_DELAY_MS = 250;

/**
 * The labs search. Its words live in the address (`?q=`), so the box in the top
 * bar and the one on the labs list always agree. On the labs list it filters
 * while you type; from any other screen `submit` opens the list.
 */
export function useLabSearch(): {
  text: string;
  setText: (text: string) => void;
  submit: () => void;
} {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const onLabs = pathname === LABS_PATH;
  const shown = onLabs ? (params.get("q") ?? "") : "";
  const [text, setText] = useState(shown);
  const applied = useRef(shown);

  // Follow the address when something else changed it, never our own typing.
  useEffect(() => {
    if (shown === applied.current) return;
    applied.current = shown;
    setText(shown);
  }, [shown]);

  useEffect(() => {
    const words = text.trim();
    if (!onLabs || words === applied.current) return;
    const timer = window.setTimeout(() => {
      applied.current = words;
      setParams(words ? { q: words } : {}, { replace: true });
    }, SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [text, onLabs, setParams]);

  const submit = () => {
    const words = text.trim();
    applied.current = words;
    navigate(words ? `${LABS_PATH}?q=${encodeURIComponent(words)}` : LABS_PATH);
  };

  return { text, setText, submit };
}

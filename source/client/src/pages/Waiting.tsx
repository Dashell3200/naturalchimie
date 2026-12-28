import { t } from "../i18n.tsx";
import { LoadingPage } from "../requests.tsx";
import { Link } from "../router.tsx";

/** A forum being read, or that cannot be. */
export const Waiting = ({ error }: { error: string }) => <LoadingPage error={error}>{error && <p><Link href="/forum">{t("community.allForums")}</Link></p>}</LoadingPage>;

import { t } from "../core/i18n.tsx";
import { LoadingPage } from "../core/requests.tsx";
import { Link } from "../core/router.tsx";

/** A forum being read, or that cannot be. */
export const Waiting = ({ error }: { error: string }) => <LoadingPage error={error}>{error && <p><Link href="/forum">{t("community.allForums")}</Link></p>}</LoadingPage>;

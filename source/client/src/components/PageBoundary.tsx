import { Component, type ReactNode } from "react";
import { t } from "../core/i18n.tsx";

type Props = { path: string; page: () => ReactNode };
/** Runs below the boundary, which only catches what breaks under it. */
const Page = ({ page }: Pick<Props, "page">) => page();

/** Keeps the menus when a page breaks. Another address tries again, and a working page keeps its state from one to the next. */
export class PageBoundary extends Component<Props, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  componentDidUpdate(before: Props) {
    if (this.state.broken && before.path !== this.props.path) this.setState({ broken: false });
  }
  render() {
    if (!this.state.broken) return <Page page={this.props.page} />;
    return <p role="alert" className="error banner">{t("common.pageBroken")} <button className="link" onClick={() => location.reload()}>{t("common.retry")}</button></p>;
  }
}

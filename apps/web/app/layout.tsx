import "./styles.css";
import type { Metadata } from "next";
import { LifelineWalletProvider } from "./wallet-provider";

export const metadata: Metadata = {
  title: "Lifeline | Phoenix liquidation protection",
  description: "Know before liquidation. Act in one signed transaction.",
};

export default function Layout({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  return (
    <html lang="en">
      <body>
        <LifelineWalletProvider>{children}</LifelineWalletProvider>
      </body>
    </html>
  );
}

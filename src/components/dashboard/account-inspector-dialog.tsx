"use client";

import React, { useMemo, useState, useEffect } from "react";
import type { Account, Transaction, Category, Loan } from "@/lib/data";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  ShieldCheck,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Scale,
  Link2Off,
  Split,
  FileWarning,
  TrendingDown,
  Copy,
} from "lucide-react";
import {
  format,
  startOfMonth,
  endOfMonth,
  isBefore,
  isWithinInterval,
  isValid,
  addMonths,
  subMonths,
} from "date-fns";
import { cn } from "@/lib/utils";

const formatCurrency = (amount: number) => {
  let val = amount;
  if (Object.is(val, -0) || isNaN(val)) val = 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
};

interface AccountInspectorDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  loans: Loan[];
  referenceDate?: Date;
}

interface MonthlyAccountAudit {
  id: string;
  name: string;
  isPrimaryEcosystem: boolean;
  openingBalance: number;
  ledgerInflow: number;
  ledgerOutflow: number;
  ledgerClosing: number;
  reportInflow: number;
  reportOutflow: number;
  reportClosing: number;
  variance: number;
  actualBalanceDiff: number | null;
}

interface IrregularityItem {
  id: string;
  severity: "error" | "warning";
  date?: string;
  account?: string;
  description: string;
  amount?: number;
  detail: string;
}

export function AccountInspectorDialog({
  isOpen,
  onOpenChange,
  accounts,
  transactions,
  categories,
  loans,
  referenceDate,
}: AccountInspectorDialogProps) {
  const [inspectMonth, setInspectMonth] = useState<Date>(
    referenceDate || new Date()
  );
  const [scanTick, setScanTick] = useState(0);

  useEffect(() => {
    if (isOpen && referenceDate) {
      setInspectMonth(referenceDate);
    }
  }, [isOpen, referenceDate]);

  const audit = useMemo(() => {
    void scanTick;
    const mStart = startOfMonth(inspectMonth);
    const mEnd = endOfMonth(inspectMonth);

    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const primaryAccount = accounts.find((a) => a.isPrimary);
    const creditCardIds = new Set(
      accounts.filter((a) => a.type === "card").map((a) => a.id)
    );
    const sbiCardId = accounts.find(
      (a) => a.type === "card" && a.name.toLowerCase().includes("sbi")
    )?.id;

    const isPrimaryCashAccount = (id?: string) =>
      id === primaryAccount?.id ||
      id === "cash-wallet" ||
      id === "digital-wallet";

    const isInPrimaryEcosystem = (id?: string) =>
      isPrimaryCashAccount(id) || (!!id && creditCardIds.has(id));

    const getAccountLabel = (id?: string, paymentMethod?: string) => {
      if (id === "cash-wallet" || paymentMethod === "cash") return "Cash Wallet";
      if (id === "digital-wallet" || paymentMethod === "digital")
        return "Digital Wallet";
      if (id === "cashback-source") return "Cashback Source";
      if (id?.startsWith("loan-virtual-account-")) {
        return id.replace("loan-virtual-account-", "").replace(/-/g, " ");
      }
      if (!id) return "Unknown";
      return accountMap.get(id)?.name || `Deleted (${id.slice(0, 6)})`;
    };

    // 1. Monthly Reconciliation Audit (Primary Ecosystem + Bank Accounts)
    const monthlyAudits: MonthlyAccountAudit[] = [];

    const calcPrimaryCashDelta = (t: Transaction): { inflow: number; outflow: number } => {
      let inflow = 0;
      let outflow = 0;
      if (t.type === "income") {
        if (
          t.accountId === primaryAccount?.id ||
          t.accountId === "cash-wallet" ||
          t.accountId === "digital-wallet" ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital"
        ) {
          inflow += Number(t.amount) || 0;
        }
      } else if (t.type === "expense") {
        if (
          (t.paymentMethod === "online" && t.accountId === primaryAccount?.id) ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital"
        ) {
          outflow += Number(t.amount) || 0;
        }
      } else if (t.type === "transfer") {
        const fromCash = isPrimaryCashAccount(t.fromAccountId);
        const toCash = isPrimaryCashAccount(t.toAccountId);
        if (fromCash && !toCash) outflow += Number(t.amount) || 0;
        if (toCash && !fromCash) inflow += Number(t.amount) || 0;
      }
      return { inflow, outflow };
    };

    if (primaryAccount) {
      let opening = 0;
      let ledgerInflow = 0;
      let ledgerOutflow = 0;

      transactions.forEach((t) => {
        if (!t || !t.date) return;
        const d = new Date(t.date);
        if (!isValid(d)) return;
        const { inflow, outflow } = calcPrimaryCashDelta(t);
        if (isBefore(d, mStart)) {
          opening += inflow - outflow;
        } else if (isWithinInterval(d, { start: mStart, end: mEnd })) {
          ledgerInflow += inflow;
          ledgerOutflow += outflow;
        }
      });

      // Compute Report Inflow & Outflow for Primary Ecosystem in inspectMonth
      let repIncome = 0;
      let repExpense = 0;
      let repLoanTaken = 0;
      let repLoanGiven = 0;
      let repRepayMade = 0;
      let repRepayRec = 0;
      let repSbiUsage = 0;
      let repSbiRepay = 0;
      let repSbiCashback = 0;
      let repSbiCharges = 0;
      let repTransferIn = 0;
      let repTransferOut = 0;

      loans.forEach((loan) => {
        if (
          !loan ||
          !loan.personName ||
          loan.personName.toLowerCase().includes("sbi credit card")
        )
          return;
        (loan.transactions || []).forEach((lt) => {
          if (!lt || !lt.date) return;
          const d = new Date(lt.date);
          if (
            isValid(d) &&
            isWithinInterval(d, { start: mStart, end: mEnd }) &&
            isInPrimaryEcosystem(lt.accountId)
          ) {
            const amt = Number(lt.amount) || 0;
            if (loan.type === "taken") {
              if (lt.type === "loan") repLoanTaken += amt;
              else repRepayMade += amt;
            } else {
              if (lt.type === "loan") repLoanGiven += amt;
              else repRepayRec += amt;
            }
          }
        });
      });

      transactions.forEach((t) => {
        if (!t || !t.date) return;
        const d = new Date(t.date);
        if (!isValid(d) || !isWithinInterval(d, { start: mStart, end: mEnd }))
          return;
        const amt = Number(t.amount) || 0;

        const isInPrimary =
          t.accountId === primaryAccount.id ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital" ||
          (!!t.accountId && creditCardIds.has(t.accountId));

        if (isInPrimary) {
          if (t.type === "income") {
            repIncome += amt;
          } else if (t.type === "expense") {
            if (t.items && t.items.length > 0) {
              t.items.forEach((item) => {
                repExpense += Number(item.amount) || 0;
              });
            } else {
              repExpense += amt;
            }
          }
        }

        const isCardTx =
          (!!t.accountId && creditCardIds.has(t.accountId)) ||
          (!!t.fromAccountId && creditCardIds.has(t.fromAccountId)) ||
          (!!t.toAccountId && creditCardIds.has(t.toAccountId));

        if (isCardTx) {
          const cardId =
            (t.accountId && creditCardIds.has(t.accountId) && t.accountId) ||
            (t.fromAccountId &&
              creditCardIds.has(t.fromAccountId) &&
              t.fromAccountId) ||
            (t.toAccountId &&
              creditCardIds.has(t.toAccountId) &&
              t.toAccountId) ||
            sbiCardId;
          const isCashback =
            t.type === "transfer" &&
            t.toAccountId === cardId &&
            t.fromAccountId === "cashback-source";
          const isRepay =
            t.type === "transfer" &&
            t.toAccountId === cardId &&
            t.fromAccountId !== "cashback-source" &&
            !creditCardIds.has(t.fromAccountId || "");
          const isCharge =
            t.type === "expense" &&
            t.accountId === cardId &&
            (t.category?.toLowerCase()?.includes("charge") ||
              t.category?.toLowerCase()?.includes("bank charge"));
          const isUsage =
            (t.type === "expense" && t.accountId === cardId && !isCharge) ||
            (t.type === "transfer" && t.fromAccountId === cardId);

          if (isUsage) repSbiUsage += amt;
          else if (isRepay) repSbiRepay += amt;
          else if (isCashback) repSbiCashback += amt;
          else if (isCharge) repSbiCharges += amt;
        }

        if (
          t.type === "transfer" &&
          isInPrimaryEcosystem(t.fromAccountId) &&
          !isInPrimaryEcosystem(t.toAccountId) &&
          !t.loanTransactionId
        ) {
          if (accountMap.has(t.toAccountId || "")) {
            repTransferOut += amt;
          }
        }
        if (
          t.type === "transfer" &&
          !isInPrimaryEcosystem(t.fromAccountId) &&
          isInPrimaryEcosystem(t.toAccountId) &&
          !t.loanTransactionId
        ) {
          if (accountMap.has(t.fromAccountId || "")) {
            repTransferIn += amt;
          }
        }
      });

      const reportInflow =
        repIncome +
        repLoanTaken +
        repRepayRec +
        repSbiUsage +
        repSbiCharges +
        repSbiCashback +
        repTransferIn;
      const reportOutflow =
        repExpense +
        repLoanGiven +
        repRepayMade +
        repSbiRepay +
        repTransferOut +
        repSbiCashback;
      const ledgerClosing = opening + ledgerInflow - ledgerOutflow;
      const reportClosing = opening + reportInflow - reportOutflow;
      const variance = reportClosing - ledgerClosing;

      const actualDiff =
        primaryAccount.actualBalance !== undefined &&
        primaryAccount.actualBalance !== null
          ? primaryAccount.balance - primaryAccount.actualBalance
          : null;

      monthlyAudits.push({
        id: primaryAccount.id,
        name: `Primary (${primaryAccount.name} + Wallets)`,
        isPrimaryEcosystem: true,
        openingBalance: opening,
        ledgerInflow,
        ledgerOutflow,
        ledgerClosing,
        reportInflow,
        reportOutflow,
        reportClosing,
        variance: Math.abs(variance) < 0.01 ? 0 : variance,
        actualBalanceDiff:
          actualDiff !== null && Math.abs(actualDiff) >= 0.01
            ? actualDiff
            : actualDiff !== null
            ? 0
            : null,
      });
    }

    // Secondary bank accounts
    accounts
      .filter((a) => !a.isPrimary && a.type !== "card")
      .forEach((acc) => {
        let opening = 0;
        let inflow = 0;
        let outflow = 0;

        transactions.forEach((t) => {
          if (!t || !t.date) return;
          const d = new Date(t.date);
          if (!isValid(d)) return;
          const amt = Number(t.amount) || 0;
          let txIn = 0;
          let txOut = 0;
          if (t.accountId === acc.id) {
            if (t.type === "income") txIn += amt;
            else if (t.type === "expense") txOut += amt;
          }
          if (t.type === "transfer") {
            if (t.toAccountId === acc.id) txIn += amt;
            if (t.fromAccountId === acc.id) txOut += amt;
          }

          if (isBefore(d, mStart)) {
            opening += txIn - txOut;
          } else if (isWithinInterval(d, { start: mStart, end: mEnd })) {
            inflow += txIn;
            outflow += txOut;
          }
        });

        const closing = opening + inflow - outflow;
        const actualDiff =
          acc.actualBalance !== undefined && acc.actualBalance !== null
            ? acc.balance - acc.actualBalance
            : null;

        monthlyAudits.push({
          id: acc.id,
          name: acc.name,
          isPrimaryEcosystem: false,
          openingBalance: opening,
          ledgerInflow: inflow,
          ledgerOutflow: outflow,
          ledgerClosing: closing,
          reportInflow: inflow,
          reportOutflow: outflow,
          reportClosing: closing,
          variance: 0,
          actualBalanceDiff:
            actualDiff !== null && Math.abs(actualDiff) >= 0.01
              ? actualDiff
              : actualDiff !== null
              ? 0
              : null,
        });
      });

    // 2. Loan <-> Transaction Sync Audit
    const loanSyncIssues: IrregularityItem[] = [];
    const loanTxMap = new Map<
      string,
      { loan: Loan; lt: Loan["transactions"][number] }
    >();
    loans.forEach((loan) => {
      if (!loan) return;
      (loan.transactions || []).forEach((lt) => {
        if (lt?.id) {
          loanTxMap.set(lt.id, { loan, lt });
        }
      });
    });

    const ledgerByLoanTxId = new Map<string, Transaction[]>();
    transactions.forEach((t) => {
      if (!t || !t.loanTransactionId) return;
      const list = ledgerByLoanTxId.get(t.loanTransactionId) || [];
      list.push(t);
      ledgerByLoanTxId.set(t.loanTransactionId, list);

      const matched = loanTxMap.get(t.loanTransactionId);
      if (!matched) {
        loanSyncIssues.push({
          id: `orphan-tx-${t.id}`,
          severity: "error",
          date: t.date,
          account: `${getAccountLabel(t.fromAccountId)} -> ${getAccountLabel(
            t.toAccountId
          )}`,
          description: t.description || "Orphan Loan Transfer",
          amount: t.amount,
          detail:
            "This ledger transfer references a loan entry that no longer exists in Loans. Reports exclude it from Transfers and cannot find it in Loans, causing a balance gap.",
        });
      } else {
        const { loan, lt } = matched;
        if (Math.abs((Number(t.amount) || 0) - (Number(lt.amount) || 0)) >= 0.01) {
          loanSyncIssues.push({
            id: `loan-amt-${t.id}`,
            severity: "error",
            date: t.date,
            account: loan.personName,
            description: t.description || `Loan (${loan.personName})`,
            amount: t.amount,
            detail: `Ledger transfer is ${formatCurrency(
              t.amount
            )}, but Loans record is ${formatCurrency(
              lt.amount
            )} (diff ${formatCurrency(t.amount - lt.amount)}).`,
          });
        }
        const txDate = t.date ? new Date(t.date) : null;
        const ltDate = lt.date ? new Date(lt.date) : null;
        if (
          txDate &&
          ltDate &&
          isValid(txDate) &&
          isValid(ltDate) &&
          format(txDate, "yyyy-MM") !== format(ltDate, "yyyy-MM")
        ) {
          loanSyncIssues.push({
            id: `loan-month-${t.id}`,
            severity: "error",
            date: t.date,
            account: loan.personName,
            description: t.description || `Loan (${loan.personName})`,
            amount: t.amount,
            detail: `Ledger date (${format(
              txDate,
              "dd/MM/yyyy"
            )}) and Loans date (${format(
              ltDate,
              "dd/MM/yyyy"
            )}) are in different months.`,
          });
        }
        if (
          lt.accountId &&
          t.fromAccountId !== lt.accountId &&
          t.toAccountId !== lt.accountId
        ) {
          loanSyncIssues.push({
            id: `loan-acc-${t.id}`,
            severity: "error",
            date: t.date,
            account: loan.personName,
            description: t.description || `Loan (${loan.personName})`,
            amount: t.amount,
            detail: `Loan points to ${getAccountLabel(
              lt.accountId
            )}, but ledger transfer uses ${getAccountLabel(
              t.fromAccountId
            )} -> ${getAccountLabel(t.toAccountId)}.`,
          });
        }
      }
    });

    loanTxMap.forEach(({ loan, lt }, ltId) => {
      if (loan.personName?.toLowerCase().includes("sbi credit card")) return;
      if (!ledgerByLoanTxId.has(ltId)) {
        loanSyncIssues.push({
          id: `unlinked-loan-${ltId}`,
          severity: "error",
          date: lt.date,
          account: getAccountLabel(lt.accountId),
          description: `${
            loan.type === "taken" ? "Loan Taken" : "Loan Given"
          } (${loan.personName})`,
          amount: lt.amount,
          detail:
            "Exists in Loans (counted in Reports) but has no matching transfer in Transactions. This causes Reports and Transactions balances to differ.",
        });
      }
    });

    // 3. Split Transaction Integrity
    const splitIssues: IrregularityItem[] = [];
    transactions.forEach((t) => {
      if (!t || t.type !== "expense" || !t.items || t.items.length === 0)
        return;
      const itemsTotal = t.items.reduce(
        (sum, item) => sum + (Number(item.amount) || 0),
        0
      );
      const diff = (Number(t.amount) || 0) - itemsTotal;
      if (Math.abs(diff) >= 0.01) {
        splitIssues.push({
          id: `split-${t.id}`,
          severity: "error",
          date: t.date,
          account: getAccountLabel(t.accountId, t.paymentMethod),
          description: t.description || "Split Expense",
          amount: t.amount,
          detail: `Recorded total is ${formatCurrency(
            t.amount
          )}, but split items sum to ${formatCurrency(
            itemsTotal
          )} (diff ${formatCurrency(diff)}).`,
        });
      }
    });

    // 4. Broken Account References / Invalid Entries
    const referenceIssues: IrregularityItem[] = [];
    const isKnownTransferEndpoint = (id?: string) => {
      if (!id) return false;
      if (
        id === "cash-wallet" ||
        id === "digital-wallet" ||
        id === "cashback-source" ||
        id.startsWith("loan-virtual-account-")
      ) {
        return true;
      }
      return accountMap.has(id);
    };

    transactions.forEach((t) => {
      if (!t) return;
      if (!t.date || !isValid(new Date(t.date))) {
        referenceIssues.push({
          id: `bad-date-${t.id}`,
          severity: "error",
          description: t.description || "Invalid Date Entry",
          amount: t.amount,
          detail: "Transaction has an invalid or missing date.",
        });
      }
      if (isNaN(Number(t.amount)) || Number(t.amount) <= 0) {
        referenceIssues.push({
          id: `bad-amt-${t.id}`,
          severity: "warning",
          date: t.date,
          account: getAccountLabel(t.accountId, t.paymentMethod),
          description: t.description || "Zero/Invalid Amount",
          amount: Number(t.amount) || 0,
          detail: "Transaction amount is zero, negative, or invalid.",
        });
      }
      if (t.type === "income") {
        if (!t.accountId || !accountMap.has(t.accountId)) {
          referenceIssues.push({
            id: `bad-inc-acc-${t.id}`,
            severity: "error",
            date: t.date,
            account: getAccountLabel(t.accountId),
            description: t.description || "Income",
            amount: t.amount,
            detail:
              "Income references a missing or deleted bank account, so it is excluded from account balances.",
          });
        }
      } else if (t.type === "expense") {
        if (
          t.paymentMethod === "online" &&
          (!t.accountId || !accountMap.has(t.accountId))
        ) {
          referenceIssues.push({
            id: `bad-exp-acc-${t.id}`,
            severity: "error",
            date: t.date,
            account: getAccountLabel(t.accountId),
            description: t.description || "Expense",
            amount: t.amount,
            detail:
              "Online expense references a missing or deleted account, so it is not deducted from any balance.",
          });
        } else if (
          t.paymentMethod !== "online" &&
          t.paymentMethod !== "cash" &&
          t.paymentMethod !== "digital"
        ) {
          referenceIssues.push({
            id: `bad-exp-pm-${t.id}`,
            severity: "error",
            date: t.date,
            description: t.description || "Expense",
            amount: t.amount,
            detail: `Expense has an unrecognized payment method ("${
              t.paymentMethod || "empty"
            }").`,
          });
        }
      } else if (t.type === "transfer") {
        if (!isKnownTransferEndpoint(t.fromAccountId)) {
          referenceIssues.push({
            id: `bad-tr-from-${t.id}`,
            severity: "error",
            date: t.date,
            account: `${getAccountLabel(t.fromAccountId)} -> ${getAccountLabel(
              t.toAccountId
            )}`,
            description: t.description || "Transfer",
            amount: t.amount,
            detail: "Transfer source account is missing or deleted.",
          });
        }
        if (!isKnownTransferEndpoint(t.toAccountId)) {
          referenceIssues.push({
            id: `bad-tr-to-${t.id}`,
            severity: "error",
            date: t.date,
            account: `${getAccountLabel(t.fromAccountId)} -> ${getAccountLabel(
              t.toAccountId
            )}`,
            description: t.description || "Transfer",
            amount: t.amount,
            detail: "Transfer destination account is missing or deleted.",
          });
        }
        if (
          !t.loanTransactionId &&
          (t.fromAccountId?.startsWith("loan-virtual-account-") ||
            t.toAccountId?.startsWith("loan-virtual-account-"))
        ) {
          referenceIssues.push({
            id: `unlinked-virtual-${t.id}`,
            severity: "error",
            date: t.date,
            account: `${getAccountLabel(t.fromAccountId)} -> ${getAccountLabel(
              t.toAccountId
            )}`,
            description: t.description || "Virtual Transfer",
            amount: t.amount,
            detail:
              "Transfer involves a virtual loan party but has no loan link, so Monthly Reports skips it from both Transfers and Loans.",
          });
        }
      }
    });

    // 5. Negative Balance & Actual Diff Warnings
    const balanceWarnings: IrregularityItem[] = [];
    const chronological = [...transactions]
      .filter((t) => t && t.date && isValid(new Date(t.date)))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const runBalances: Record<string, number> = {
      "cash-wallet": 0,
      "digital-wallet": 0,
    };
    accounts.forEach((a) => {
      if (a.type !== "card") runBalances[a.id] = 0;
    });

    const negativeEvents: IrregularityItem[] = [];
    chronological.forEach((t) => {
      const amt = Number(t.amount) || 0;
      const touched = new Set<string>();

      if (t.type === "income" && t.accountId && runBalances[t.accountId] !== undefined) {
        runBalances[t.accountId] += amt;
        touched.add(t.accountId);
      } else if (t.type === "expense") {
        if (t.paymentMethod === "cash") {
          runBalances["cash-wallet"] -= amt;
          touched.add("cash-wallet");
        } else if (t.paymentMethod === "digital") {
          runBalances["digital-wallet"] -= amt;
          touched.add("digital-wallet");
        } else if (
          t.paymentMethod === "online" &&
          t.accountId &&
          runBalances[t.accountId] !== undefined
        ) {
          runBalances[t.accountId] -= amt;
          touched.add(t.accountId);
        }
      } else if (t.type === "transfer") {
        if (t.fromAccountId && runBalances[t.fromAccountId] !== undefined) {
          runBalances[t.fromAccountId] -= amt;
          touched.add(t.fromAccountId);
        }
        if (t.toAccountId && runBalances[t.toAccountId] !== undefined) {
          runBalances[t.toAccountId] += amt;
          touched.add(t.toAccountId);
        }
      }

      const d = new Date(t.date);
      if (isWithinInterval(d, { start: mStart, end: mEnd })) {
        touched.forEach((accId) => {
          if (runBalances[accId] < -0.01) {
            negativeEvents.push({
              id: `neg-${t.id}-${accId}`,
              severity: "warning",
              date: t.date,
              account: getAccountLabel(accId),
              description: t.description || t.type,
              amount: amt,
              detail: `${getAccountLabel(
                accId
              )} dipped to ${formatCurrency(
                runBalances[accId]
              )} after this entry. Check if an inflow/transfer on the same day was entered with a later date.`,
            });
          }
        });
      }
    });

    accounts.forEach((acc) => {
      if (acc.actualBalance === undefined || acc.actualBalance === null) return;
      const calcVal =
        acc.type === "card" ? (acc.limit || 0) - acc.balance : acc.balance;
      const diff = calcVal - acc.actualBalance;
      if (Math.abs(diff) >= 0.01) {
        balanceWarnings.push({
          id: `actual-diff-${acc.id}`,
          severity: "warning",
          account: acc.name,
          description: "Actual vs Calculated Mismatch",
          amount: diff,
          detail: `App calculates ${formatCurrency(
            calcVal
          )}, while Actual entered is ${formatCurrency(
            acc.actualBalance
          )} (diff ${formatCurrency(diff)}).`,
        });
      }
    });
    balanceWarnings.push(...negativeEvents.slice(-25).reverse());

    // 6. Potential Duplicate Detection (within inspected month)
    const duplicateIssues: IrregularityItem[] = [];
    const seenMap = new Map<string, Transaction[]>();
    transactions.forEach((t) => {
      if (!t || !t.date) return;
      const d = new Date(t.date);
      if (!isValid(d) || !isWithinInterval(d, { start: mStart, end: mEnd }))
        return;
      const key = [
        format(d, "yyyy-MM-dd"),
        t.type,
        (Number(t.amount) || 0).toFixed(2),
        t.accountId || t.fromAccountId || t.paymentMethod || "",
        t.toAccountId || "",
        (t.description || "").trim().toLowerCase(),
      ].join("|");
      const list = seenMap.get(key) || [];
      list.push(t);
      seenMap.set(key, list);
    });

    seenMap.forEach((list, key) => {
      if (list.length > 1) {
        const sample = list[0];
        duplicateIssues.push({
          id: `dup-${key}`,
          severity: "warning",
          date: sample.date,
          account:
            sample.type === "transfer"
              ? `${getAccountLabel(sample.fromAccountId)} -> ${getAccountLabel(
                  sample.toAccountId
                )}`
              : getAccountLabel(sample.accountId, sample.paymentMethod),
          description: sample.description || sample.type,
          amount: sample.amount,
          detail: `Found ${list.length} identical entries on ${format(
            new Date(sample.date),
            "dd/MM/yyyy"
          )} for ${formatCurrency(sample.amount)}. Verify if intentional or duplicated.`,
        });
      }
    });

    const reconciliationErrors = monthlyAudits.filter(
      (a) => Math.abs(a.variance) >= 0.01
    );

    const criticalCount =
      reconciliationErrors.length +
      loanSyncIssues.length +
      splitIssues.length +
      referenceIssues.filter((i) => i.severity === "error").length;

    const warningCount =
      balanceWarnings.length +
      duplicateIssues.length +
      referenceIssues.filter((i) => i.severity === "warning").length;

    return {
      monthlyAudits,
      reconciliationErrors,
      loanSyncIssues,
      splitIssues,
      referenceIssues,
      balanceWarnings,
      duplicateIssues,
      criticalCount,
      warningCount,
      totalScanned: transactions.length,
    };
  }, [accounts, transactions, loans, inspectMonth, scanTick, categories]);

  const renderIssueTable = (items: IrregularityItem[], emptyMessage: string) => {
    if (items.length === 0) {
      return (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
          <span>{emptyMessage}</span>
        </div>
      );
    }

    return (
      <div className="rounded-md border overflow-x-auto">
        <Table className="text-xs">
          <TableHeader>
            <TableRow className="bg-muted/40">
              <TableHead className="w-24">Date</TableHead>
              <TableHead className="w-36">Account</TableHead>
              <TableHead className="w-40">Description</TableHead>
              <TableHead className="w-28 text-right">Amount</TableHead>
              <TableHead>Finding</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="tabular-nums whitespace-nowrap">
                  {item.date && isValid(new Date(item.date))
                    ? format(new Date(item.date), "dd/MM/yy")
                    : "-"}
                </TableCell>
                <TableCell className="font-medium">
                  {item.account || "-"}
                </TableCell>
                <TableCell className="max-w-[180px] truncate" title={item.description}>
                  {item.description}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                  {item.amount !== undefined ? formatCurrency(item.amount) : "-"}
                </TableCell>
                <TableCell className="text-muted-foreground leading-relaxed">
                  {item.detail}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b bg-muted/20">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  "h-10 w-10 rounded-lg flex items-center justify-center flex-shrink-0",
                  audit.criticalCount > 0
                    ? "bg-red-500/10 text-red-600"
                    : audit.warningCount > 0
                    ? "bg-amber-500/10 text-amber-600"
                    : "bg-emerald-500/10 text-emerald-600"
                )}
              >
                {audit.criticalCount > 0 ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div>
                <DialogTitle className="text-lg font-bold tracking-tight">
                  Account Irregularity Inspector
                </DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Audits ledger balances, monthly reports, loans, split items,
                  and references for {format(inspectMonth, "MMMM yyyy")}.
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-center">
              <div className="inline-flex items-center gap-1 rounded-md border bg-background p-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setInspectMonth((d) => subMonths(d, 1))}
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="text-xs font-semibold tabular-nums w-28 text-center">
                  {format(inspectMonth, "MMM yyyy")}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setInspectMonth((d) => addMonths(d, 1))}
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => setScanTick((t) => t + 1)}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Re-scan
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border bg-card p-3">
              <p className="text-[11px] font-medium text-muted-foreground">
                Overall Health
              </p>
              <p
                className={cn(
                  "text-base font-bold mt-1 flex items-center gap-1.5",
                  audit.criticalCount > 0
                    ? "text-red-600"
                    : audit.warningCount > 0
                    ? "text-amber-600"
                    : "text-emerald-600"
                )}
              >
                {audit.criticalCount > 0 ? (
                  <>
                    <XCircle className="h-4 w-4" /> Action Needed
                  </>
                ) : audit.warningCount > 0 ? (
                  <>
                    <AlertTriangle className="h-4 w-4" /> Review Warnings
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> All Reconciled
                  </>
                )}
              </p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-[11px] font-medium text-muted-foreground">
                Critical Irregularities
              </p>
              <p
                className={cn(
                  "text-xl font-bold font-mono tabular-nums mt-0.5",
                  audit.criticalCount > 0 ? "text-red-600" : "text-emerald-600"
                )}
              >
                {audit.criticalCount}
              </p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-[11px] font-medium text-muted-foreground">
                Warnings ({format(inspectMonth, "MMM")})
              </p>
              <p
                className={cn(
                  "text-xl font-bold font-mono tabular-nums mt-0.5",
                  audit.warningCount > 0 ? "text-amber-600" : "text-emerald-600"
                )}
              >
                {audit.warningCount}
              </p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-[11px] font-medium text-muted-foreground">
                Entries Audited
              </p>
              <p className="text-xl font-bold font-mono tabular-nums mt-0.5 text-foreground">
                {audit.totalScanned}
              </p>
            </div>
          </div>

          <Tabs defaultValue="reconciliation" className="w-full">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="reconciliation" className="text-xs">
                <Scale className="mr-1.5 h-3.5 w-3.5" />
                Monthly Reconciliation ({format(inspectMonth, "MMM yyyy")})
              </TabsTrigger>
              <TabsTrigger value="checks" className="text-xs">
                <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                Irregularity Checks ({audit.criticalCount + audit.warningCount})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="reconciliation" className="mt-4 space-y-3">
              <p className="text-xs text-muted-foreground">
                Verifies that{" "}
                <strong className="text-foreground">
                  Opening Balance + Monthly Net Flow = End-of-Month Ledger
                  Closing Balance
                </strong>{" "}
                across Primary (SBI + Wallets) and every bank account.
              </p>
              <div className="rounded-lg border overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead>Account</TableHead>
                      <TableHead className="text-right">Opening Bal.</TableHead>
                      <TableHead className="text-right">
                        Report Net Flow
                      </TableHead>
                      <TableHead className="text-right">
                        Report Closing
                      </TableHead>
                      <TableHead className="text-right">
                        Ledger Closing
                      </TableHead>
                      <TableHead className="text-right">Variance</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {audit.monthlyAudits.map((row) => {
                      const netFlow = row.reportInflow - row.reportOutflow;
                      const hasVar = Math.abs(row.variance) >= 0.01;
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="font-semibold">
                            {row.name}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatCurrency(row.openingBalance)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-mono tabular-nums",
                              netFlow >= 0 ? "text-emerald-600" : "text-red-600"
                            )}
                          >
                            {netFlow >= 0 ? "+" : ""}
                            {formatCurrency(netFlow)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums font-medium">
                            {formatCurrency(row.reportClosing)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums font-semibold">
                            {formatCurrency(row.ledgerClosing)}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-mono tabular-nums font-bold",
                              hasVar ? "text-red-600" : "text-emerald-600"
                            )}
                          >
                            {hasVar
                              ? formatCurrency(row.variance)
                              : "Matched (₹0.00)"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              {audit.reconciliationErrors.length > 0 && (
                <div className="rounded-md border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-300 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" />
                    Why is there a variance?
                  </p>
                  <p>
                    Switch to the <strong>Irregularity Checks</strong> tab above
                    to see the exact Loan sync, Split total, or Account
                    reference entries causing the difference.
                  </p>
                </div>
              )}
            </TabsContent>

            <TabsContent value="checks" className="mt-4">
              <Accordion
                type="multiple"
                defaultValue={[
                  ...(audit.loanSyncIssues.length > 0 ? ["loans"] : []),
                  ...(audit.splitIssues.length > 0 ? ["splits"] : []),
                  ...(audit.referenceIssues.length > 0 ? ["refs"] : []),
                  ...(audit.balanceWarnings.length > 0 ? ["balances"] : []),
                  ...(audit.duplicateIssues.length > 0 ? ["dups"] : []),
                ]}
                className="w-full space-y-2"
              >
                <AccordionItem value="loans" className="rounded-lg border px-3">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-3 text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <Link2Off className="h-4 w-4 text-primary" />
                        Loan ↔ Ledger Sync Check
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          audit.loanSyncIssues.length > 0
                            ? "text-red-600"
                            : "text-emerald-600"
                        )}
                      >
                        {audit.loanSyncIssues.length === 0
                          ? "Passed"
                          : `${audit.loanSyncIssues.length} issue(s)`}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    {renderIssueTable(
                      audit.loanSyncIssues,
                      "All loan records and ledger transfers are properly linked and match in amount, date, and account."
                    )}
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="splits" className="rounded-lg border px-3">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-3 text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <Split className="h-4 w-4 text-primary" />
                        Split Expense Integrity Check
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          audit.splitIssues.length > 0
                            ? "text-red-600"
                            : "text-emerald-600"
                        )}
                      >
                        {audit.splitIssues.length === 0
                          ? "Passed"
                          : `${audit.splitIssues.length} mismatch(es)`}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    {renderIssueTable(
                      audit.splitIssues,
                      "Every multi-item expense matches the sum of its split items."
                    )}
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="refs" className="rounded-lg border px-3">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-3 text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <FileWarning className="h-4 w-4 text-primary" />
                        Account &amp; Reference Validity
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          audit.referenceIssues.length > 0
                            ? "text-red-600"
                            : "text-emerald-600"
                        )}
                      >
                        {audit.referenceIssues.length === 0
                          ? "Passed"
                          : `${audit.referenceIssues.length} issue(s)`}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    {renderIssueTable(
                      audit.referenceIssues,
                      "All transactions reference valid active accounts, payment methods, dates, and amounts."
                    )}
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem
                  value="balances"
                  className="rounded-lg border px-3"
                >
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-3 text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <TrendingDown className="h-4 w-4 text-primary" />
                        Negative Balances &amp; Actual Diffs (
                        {format(inspectMonth, "MMM yyyy")})
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          audit.balanceWarnings.length > 0
                            ? "text-amber-600"
                            : "text-emerald-600"
                        )}
                      >
                        {audit.balanceWarnings.length === 0
                          ? "Clean"
                          : `${audit.balanceWarnings.length} alert(s)`}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    {renderIssueTable(
                      audit.balanceWarnings,
                      "No negative bank/wallet balances or Actual vs Calculated differences found for this month."
                    )}
                  </AccordionContent>
                </AccordionItem>

                <AccordionItem value="dups" className="rounded-lg border px-3">
                  <AccordionTrigger className="py-3 hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-3 text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <Copy className="h-4 w-4 text-primary" />
                        Potential Duplicate Entries (
                        {format(inspectMonth, "MMM yyyy")})
                      </span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          audit.duplicateIssues.length > 0
                            ? "text-amber-600"
                            : "text-emerald-600"
                        )}
                      >
                        {audit.duplicateIssues.length === 0
                          ? "None found"
                          : `${audit.duplicateIssues.length} group(s)`}
                      </span>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pb-3">
                    {renderIssueTable(
                      audit.duplicateIssues,
                      "No duplicate entries detected for this month."
                    )}
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}

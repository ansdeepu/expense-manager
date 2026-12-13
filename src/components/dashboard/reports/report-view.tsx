
"use client";

import React, { useState, useMemo, useEffect } from "react";
import type { Transaction, Category, Account, Loan, LoanTransaction } from "@/lib/data";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { BookText, TrendingUp, TrendingDown, IndianRupee, ChevronDown, ChevronUp, ChevronRight, Landmark, ShieldCheck, AlertTriangle, ArrowRightLeft, Trash2, FolderTree } from "lucide-react";
import { format, startOfMonth, endOfMonth, isWithinInterval, isValid, isBefore, parseISO } from "date-fns";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from "@/components/ui/table";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useReportDate } from "@/context/report-date-context";
import { FinancialAdvice } from "./financial-advice";
import { cn } from "@/lib/utils";
import { db } from "@/lib/firebase";
import { addDoc, collection, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { useAuthState } from "@/hooks/use-auth-state";
import { useToast } from "@/hooks/use-toast";

const POST_BANK_PARENT_STORAGE_KEY = "post_bank_subfund_parents_v1";

const DEFAULT_STAFF_CLUB_CHILD_PATTERNS = [
  "jayaram treatment",
  "slr retirement",
  "onam celebration",
];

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

type CategoryBreakdown = {
  [key: string]: { total: number; budget: number; subcategories: { [key: string]: number } } 
};

type ReportData = {
  totalIncome: number;
  totalExpense: number; 
  incomeByCategory: CategoryBreakdown;
  expenseByCategory: CategoryBreakdown; 
  regularExpenseByCategory: CategoryBreakdown;
  occasionalExpenseByCategory: CategoryBreakdown;
  totalRegularExpense: number;
  totalOccasionalExpense: number;
  totalIncomeBudget: number;
  totalExpenseBudget: number;
  totalRegularBudget: number;
  totalOccasionalBudget: number;
};

type AggregatedEntry = {
    name: string;
    amount: number;
};

export function ReportView({ 
  transactions = [], 
  categories = [], 
  accounts = [], 
  loans = [], 
  accountId, 
  isPrimaryReport,
  onOpenInspector,
 }: { 
  transactions?: Transaction[], 
  categories?: Category[], 
  accounts?: Account[], 
  loans?: Loan[], 
  isOverallSummary?: boolean, 
  accountId?: string, 
  isPrimaryReport?: boolean,
  onOpenInspector?: () => void,
 }) {
  const [user] = useAuthState();
  const { toast } = useToast();

  const getCategoryType = useMemo(() => (catName: string) => {
      const norm = (catName || "").trim().toLowerCase();
      const mainCat = categories.find(c => c && c.name?.trim().toLowerCase() === norm);
      if (mainCat) return mainCat.type;
      const incomeParent = categories.find(
        c => c && c.type === "income" && c.subcategories?.some(s => s.name?.trim().toLowerCase() === norm)
      );
      if (incomeParent) return incomeParent.type;
      const parentCat = categories.find(c => c && c.subcategories?.some(s => s.name?.trim().toLowerCase() === norm));
      return parentCat?.type;
  }, [categories]);

  const { currentDate } = useReportDate();
  
  const [isInflowOpen, setIsInflowOpen] = useState(false);
  const [isOutflowOpen, setIsOutflowOpen] = useState(false);
  const [isNetOpen, setIsNetOpen] = useState(false);

  // Internal Sub-Fund Settlement / Transfer state (for Post Bank sub-funds)
  const [isSubFundDialogOpen, setIsSubFundDialogOpen] = useState(false);
  const [moveFromSubFund, setMoveFromSubFund] = useState("");
  const [moveToSubFund, setMoveToSubFund] = useState("");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveDate, setMoveDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [moveDescription, setMoveDescription] = useState("");
  const [isSavingSubFundMove, setIsSavingSubFundMove] = useState(false);
  const [deletingSubFundTxId, setDeletingSubFundTxId] = useState<string | null>(null);

  // Hierarchical Main Category -> Sub-Category grouping state for Post Bank
  const [localParentOverrides, setLocalParentOverrides] = useState<Record<string, string>>({});
  const [isGroupingDialogOpen, setIsGroupingDialogOpen] = useState(false);
  const [draftParentMap, setDraftParentMap] = useState<Record<string, string>>({});
  const [isSavingGrouping, setIsSavingGrouping] = useState(false);
  const [collapsedMainGroups, setCollapsedMainGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(POST_BANK_PARENT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          setLocalParentOverrides(parsed);
        }
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleMainGroupCollapse = (mainName: string) => {
    setCollapsedMainGroups(prev => ({
      ...prev,
      [mainName]: !prev[mainName],
    }));
  };

  const monthStart = useMemo(() => startOfMonth(currentDate), [currentDate]);
  const monthEnd = useMemo(() => endOfMonth(currentDate), [currentDate]);
  const currentMonthName = useMemo(() => format(currentDate, "MMM"), [currentDate]);

  const primaryAccount = useMemo(() => accounts.find(a => a && a.isPrimary), [accounts]);
  const creditCardIds = useMemo(() => new Set(accounts.filter(a => a && a.type === 'card').map(a => a.id)), [accounts]);
  const sbiCardId = useMemo(
    () =>
      (accounts.find(a => a && a.type === 'card' && a.isPrimary) ||
        accounts.find(a => a && a.name?.toLowerCase().includes('sbi') && a.type === 'card') ||
        accounts.find(a => a && a.type === 'card'))?.id,
    [accounts]
  );

  const accountInfo = useMemo(() => accounts.find(a => a && a.id === accountId), [accounts, accountId]);
  const accountName = accountInfo?.name || 'Account';
  const isPostBank = accountName.toLowerCase().includes('post bank');

  const openSettleSubFundDialog = (
    targetCat?: { name: string; balance: number; parentCategory?: string },
    allSubFunds?: { name: string; balance: number; parentCategory?: string }[]
  ) => {
    const defaultMainFund =
      (targetCat?.parentCategory &&
        allSubFunds?.find(
          c => c.name.trim().toLowerCase() === targetCat.parentCategory!.trim().toLowerCase()
        )?.name) ||
      allSubFunds?.find(c => c.name.trim().toLowerCase().includes("staff club"))?.name ||
      allSubFunds?.[0]?.name ||
      "Staff Club Accounts";

    if (targetCat) {
      const isMainFund = targetCat.name.trim().toLowerCase() === defaultMainFund.trim().toLowerCase();
      if (targetCat.balance < -0.01 && !isMainFund) {
        // Deficit sub-fund (e.g. SLR Retirement - Jan 2026: -1000) -> Move from Parent Main Category to targetCat
        const absAmt = Math.abs(targetCat.balance);
        setMoveFromSubFund(defaultMainFund);
        setMoveToSubFund(targetCat.name);
        setMoveAmount(Number.isInteger(absAmt) ? String(absAmt) : absAmt.toFixed(2));
        setMoveDescription(`Moved from ${defaultMainFund} to ${targetCat.name}`);
      } else if (targetCat.balance > 0.01 && !isMainFund) {
        // Surplus sub-fund (e.g. Onam Celebration 2026: +310) -> Move from targetCat to Parent Main Category
        const absAmt = Math.abs(targetCat.balance);
        setMoveFromSubFund(targetCat.name);
        setMoveToSubFund(defaultMainFund);
        setMoveAmount(Number.isInteger(absAmt) ? String(absAmt) : absAmt.toFixed(2));
        setMoveDescription(`Moved balance from ${targetCat.name} to ${defaultMainFund}`);
      } else {
        const otherFund = allSubFunds?.find(c => c.name !== targetCat.name)?.name || "";
        setMoveFromSubFund(targetCat.name);
        setMoveToSubFund(otherFund);
        setMoveAmount("");
        setMoveDescription("");
      }
    } else {
      const otherFund = allSubFunds?.find(c => c.name !== defaultMainFund)?.name || "";
      setMoveFromSubFund(defaultMainFund);
      setMoveToSubFund(otherFund);
      setMoveAmount("");
      setMoveDescription("");
    }
    setMoveDate(format(new Date(), "yyyy-MM-dd"));
    setIsSubFundDialogOpen(true);
  };

  const openGroupingDialog = (
    allSubFunds: { name: string; parentCategory?: string }[]
  ) => {
    const nextDraft: Record<string, string> = {};
    allSubFunds.forEach(item => {
      nextDraft[item.name] = item.parentCategory || "__MAIN__";
    });
    setDraftParentMap(nextDraft);
    setIsGroupingDialogOpen(true);
  };

  const handleSaveGrouping = async () => {
    setIsSavingGrouping(true);
    try {
      // Prevent circular references (a category whose parent is itself or another child)
      const cleanedMap: Record<string, string> = {};
      Object.entries(draftParentMap).forEach(([catName, parentVal]) => {
        if (!parentVal || parentVal === "__MAIN__" || parentVal === catName) {
          cleanedMap[catName.trim().toLowerCase()] = "__MAIN__";
        } else {
          cleanedMap[catName.trim().toLowerCase()] = parentVal;
        }
      });

      setLocalParentOverrides(cleanedMap);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            POST_BANK_PARENT_STORAGE_KEY,
            JSON.stringify(cleanedMap)
          );
        } catch {
          // Ignore storage error
        }
      }

      // Also persist parentCategory on all "Post Bank" category documents in Firestore
      if (user && db) {
        const postBankDocs = categories.filter(
          c => c && c.name && c.name.trim().toLowerCase() === "post bank"
        );
        await Promise.all(
          postBankDocs.map(async catDoc => {
            const updatedSubs = (catDoc.subcategories || []).map(sub => {
              const key = (sub?.name || "").trim().toLowerCase();
              const assigned = cleanedMap[key];
              return {
                ...sub,
                parentCategory: assigned || sub.parentCategory || "__MAIN__",
              };
            });
            await updateDoc(doc(db, "categories", catDoc.id), {
              subcategories: updatedSubs,
            });
          })
        );
      }

      toast({
        title: "Category Grouping Updated",
        description: "Post Bank main categories and sub-categories have been updated.",
      });
      setIsGroupingDialogOpen(false);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Could not save grouping",
        description: err?.message || "Please try again.",
      });
    } finally {
      setIsSavingGrouping(false);
    }
  };

  const handleSaveSubFundMove = async () => {
    if (!user || !db || !accountId) return;
    const fromSub = moveFromSubFund.trim();
    const toSub = moveToSubFund.trim();
    const parsedAmount = Number(moveAmount);

    if (!fromSub || !toSub) {
      toast({
        variant: "destructive",
        title: "Missing Sub-Fund",
        description: "Please select both From Sub-Fund and To Sub-Fund.",
      });
      return;
    }
    if (fromSub.toLowerCase() === toSub.toLowerCase()) {
      toast({
        variant: "destructive",
        title: "Same Sub-Fund Selected",
        description: "From Sub-Fund and To Sub-Fund must be different.",
      });
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast({
        variant: "destructive",
        title: "Invalid Amount",
        description: "Please enter a valid positive amount to move.",
      });
      return;
    }

    setIsSavingSubFundMove(true);
    try {
      const parsedDate = moveDate ? new Date(`${moveDate}T12:00:00`) : new Date();
      const isoDate = isValid(parsedDate) ? parsedDate.toISOString() : new Date().toISOString();
      const desc =
        moveDescription.trim() || `Sub-Fund Transfer: ${fromSub} → ${toSub}`;

      await addDoc(collection(db, "transactions"), {
        userId: user.uid,
        date: isoDate,
        description: desc,
        amount: parsedAmount,
        type: "transfer",
        accountId: accountId,
        fromAccountId: accountId,
        toAccountId: accountId,
        category: "POST Bank",
        subcategory: toSub,
        isSubFundTransfer: true,
        fromSubcategory: fromSub,
        toSubcategory: toSub,
      });

      toast({
        title: "Sub-Fund Balance Moved",
        description: `Moved ${formatCurrency(parsedAmount)} from ${fromSub} to ${toSub}.`,
      });
      setIsSubFundDialogOpen(false);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Failed to Move Sub-Fund Balance",
        description: err?.message || "Please try again.",
      });
    } finally {
      setIsSavingSubFundMove(false);
    }
  };

  const handleDeleteSubFundMove = async (txId: string) => {
    if (!user || !db || !txId) return;
    setDeletingSubFundTxId(txId);
    try {
      await deleteDoc(doc(db, "transactions", txId));
      toast({
        title: "Sub-Fund Move Reversed",
        description: "The internal sub-fund settlement entry was removed.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Could not remove settlement",
        description: err?.message || "Please try again.",
      });
    } finally {
      setDeletingSubFundTxId(null);
    }
  };

  const creditCardNames = useMemo(
    () =>
      new Set(
        accounts
          .filter(a => a && a.type === 'card' && a.name)
          .map(a => a.name.trim().toLowerCase())
      ),
    [accounts]
  );

  const allTimeLoanDetails = useMemo(() => {
    if (!loans) return [];
    const filteredLoans = loans.filter(l => {
      if (!l || !l.personName) return false;
      const lower = l.personName.trim().toLowerCase();
      return !lower.includes('sbi credit card') && !creditCardNames.has(lower);
    });

    return filteredLoans.map(l => {
        let accountSpecificTransactions: LoanTransaction[] = [];
        
        if (isPrimaryReport) {
            const ecosystemIds = new Set([primaryAccount?.id, 'cash-wallet', 'digital-wallet', ...Array.from(creditCardIds)]);
            accountSpecificTransactions = (l.transactions || []).filter(tx => tx && tx.accountId && ecosystemIds.has(tx.accountId));
        } else {
            const isMatchByName = l.personName?.toLowerCase() === accountName.toLowerCase();
            accountSpecificTransactions = (l.transactions || []).filter(tx => tx && (tx.accountId === accountId || isMatchByName));
        }

        if (accountSpecificTransactions.length === 0) return null;
        
        const sortedTxs = [...accountSpecificTransactions].sort((a, b) => {
            const dateA = a.date ? new Date(a.date).getTime() : 0;
            const dateB = b.date ? new Date(b.date).getTime() : 0;
            return dateA - dateB;
        });
        
        let runningBalance = 0;
        const txsWithRunningBalance = sortedTxs.map(tx => {
            if (tx.type === 'loan') runningBalance += tx.amount;
            else runningBalance -= tx.amount;
            return { ...tx, currentBalance: runningBalance };
        });

        const totalGiven = accountSpecificTransactions.filter(tx => tx.type === 'loan').reduce((sum, tx) => sum + tx.amount, 0);
        const totalRepayment = accountSpecificTransactions.filter(tx => tx.type === 'repayment').reduce((sum, tx) => sum + tx.amount, 0);
        
        const isSelfInteraction = (!isPrimaryReport && l.personName?.toLowerCase() === accountName.toLowerCase());
        const displayName = isSelfInteraction ? "SBI Bank" : l.personName;

        let effectiveType = l.type;
        if (isSelfInteraction) {
            effectiveType = l.type === 'given' ? 'taken' : 'given';
        }

        return {
            id: l.id,
            personName: displayName,
            type: effectiveType,
            isSelfInteraction,
            totalGiven,
            totalRepayment,
            balance: totalGiven - totalRepayment,
            transactions: txsWithRunningBalance.reverse()
        };
    }).filter(Boolean);
  }, [loans, isPrimaryReport, primaryAccount, creditCardIds, creditCardNames, accountId, accountName]);

  const loanTakenDetails = useMemo(() => {
    return allTimeLoanDetails.filter(l => l && l.type === 'taken').sort((a, b) => (b?.balance || 0) - (a?.balance || 0));
  }, [allTimeLoanDetails]);

  const loanGivenDetails = useMemo(() => {
    return allTimeLoanDetails.filter(l => l && l.type === 'given').sort((a, b) => (b?.balance || 0) - (a?.balance || 0));
  }, [allTimeLoanDetails]);

  const loanTakenTotal = useMemo(() => {
    return loanTakenDetails.reduce((acc, l) => ({
        totalLoan: acc.totalLoan + (l?.totalGiven || 0),
        totalRepayment: acc.totalRepayment + (l?.totalRepayment || 0),
        balance: acc.balance + (l?.balance || 0)
    }), { totalLoan: 0, totalRepayment: 0, balance: 0 });
  }, [loanTakenDetails]);

  const loanGivenTotal = useMemo(() => {
    return loanGivenDetails.reduce((acc, l) => ({
        totalLoan: acc.totalLoan + (l?.totalGiven || 0),
        totalRepayment: acc.totalRepayment + (l?.totalRepayment || 0),
        balance: acc.balance + (l?.balance || 0)
    }), { totalLoan: 0, totalRepayment: 0, balance: 0 });
  }, [loanGivenDetails]);

  const secondaryAccountSummary = useMemo(() => {
    if (isPrimaryReport || !accountId) return null;

    let allTimeInflow = 0;
    let allTimeOutflow = 0;
    const allAccountIncomeDetails: Record<string, number> = {};
    const allAccountExpenseDetails: Record<string, number> = {};
    let totalTransferCredit = 0;
    let totalTransferDebit = 0;
    let totalLoanInflow = 0;
    let totalLoanOutflow = 0;

    transactions.forEach(t => {
        if (!t || t.isSubFundTransfer) return;
        const isRelated = t.accountId === accountId || t.fromAccountId === accountId || t.toAccountId === accountId;
        if (!isRelated) return;

        if (t.accountId === accountId) {
            const normAccName = accountName.trim().toLowerCase();
            const resolveSecondaryCatLabel = (rawCat?: string, rawSub?: string, fallback = 'Other') => {
                const c = (rawCat || '').trim();
                const s = (rawSub || '').trim();
                if (s && (!c || c.toLowerCase() === normAccName)) {
                    return s;
                }
                return c || s || fallback;
            };

            if (t.type === 'income') {
                const label = resolveSecondaryCatLabel(t.category, t.subcategory, 'Other');
                allAccountIncomeDetails[label] = (allAccountIncomeDetails[label] || 0) + t.amount;
            }
            if (t.type === 'expense') {
                if (t.items && t.items.length > 0) {
                    t.items.forEach(item => {
                        const rawCat = item.category || categories.find(c => c && c.id === item.categoryId)?.name;
                        const label = resolveSecondaryCatLabel(rawCat, item.subcategory, 'Other');
                        allAccountExpenseDetails[label] = (allAccountExpenseDetails[label] || 0) + (Number(item.amount) || 0);
                    });
                } else {
                    const rawCat = t.category || categories.find(c => c && c.id === t.categoryId)?.name;
                    const label = resolveSecondaryCatLabel(rawCat, t.subcategory, 'Other');
                    allAccountExpenseDetails[label] = (allAccountExpenseDetails[label] || 0) + t.amount;
                }
            }
        }
        
        if (t.type === 'transfer') {
            if (t.toAccountId === accountId) {
                if (t.loanTransactionId) totalLoanInflow += t.amount;
                else totalTransferCredit += t.amount;
            }
            if (t.fromAccountId === accountId) {
                if (t.loanTransactionId) totalLoanOutflow += t.amount;
                else totalTransferDebit += t.amount;
            }
        }
    });

    const incomeSum = Object.values(allAccountIncomeDetails).reduce((s, a) => s + a, 0) + totalTransferCredit;
    const expenseSum = Object.values(allAccountExpenseDetails).reduce((s, a) => s + a, 0) + totalTransferDebit;
    allTimeInflow = incomeSum + totalLoanInflow;
    allTimeOutflow = expenseSum + totalLoanOutflow;
    const closingBalance = allTimeInflow - allTimeOutflow;

    let prevBal = 0;
    transactions.forEach(t => {
      if (!t || !t.date || t.isSubFundTransfer) return;
      const d = new Date(t.date);
      if (!isValid(d) || !isBefore(d, monthStart)) return;
      if (t.accountId === accountId) {
        if (t.type === 'income') prevBal += t.amount;
        else if (t.type === 'expense') prevBal -= t.amount;
      }
      if (t.type === 'transfer') {
        if (t.fromAccountId === accountId) prevBal -= t.amount;
        if (t.toAccountId === accountId) prevBal += t.amount;
      }
    });

    const currentInflow = transactions.reduce((sum, t) => {
        if (!t || !t.date || t.isSubFundTransfer) return sum;
        const d = new Date(t.date);
        if (!isValid(d) || !isWithinInterval(d, { start: monthStart, end: monthEnd })) return sum;
        return (t.accountId === accountId && t.type === 'income') || (t.toAccountId === accountId && t.type === 'transfer') ? sum + t.amount : sum;
    }, 0);
    const currentOutflow = transactions.reduce((sum, t) => {
        if (!t || !t.date || t.isSubFundTransfer) return sum;
        const d = new Date(t.date);
        if (!isValid(d) || !isWithinInterval(d, { start: monthStart, end: monthEnd })) return sum;
        return (t.accountId === accountId && t.type === 'expense') || (t.fromAccountId === accountId && t.type === 'transfer') ? sum + t.amount : sum;
    }, 0);
    const monthClosingBalance = prevBal + currentInflow - currentOutflow;

    const incomeCategories = categories.filter(c => c && c.type === 'income');
    const bankExpenseCategories = categories.filter(c => c && c.type === 'bank-expense');
    
    // Merge subcategories from ALL "Post Bank" category documents (across income, bank-expense, and expense)
    const postBankCats = categories.filter(
        c => c && c.name && c.name.trim().toLowerCase() === 'post bank'
    );
    const subcatMap = new Map<string, string>();
    const firestoreParentMap = new Map<string, string>();
    postBankCats.forEach(catDoc => {
        (catDoc.subcategories || []).forEach(s => {
            const clean = (s?.name || '').trim();
            if (clean) {
                const lower = clean.toLowerCase();
                if (!subcatMap.has(lower)) {
                    subcatMap.set(lower, clean);
                }
                if (s.parentCategory && !firestoreParentMap.has(lower)) {
                    firestoreParentMap.set(lower, s.parentCategory);
                }
            }
        });
    });

    // Also include any subcategory directly used on Post Bank transactions so no transaction is ever orphaned
    if (isPostBank) {
        transactions.forEach(t => {
            if (!t) return;
            const isRelated = t.accountId === accountId || t.fromAccountId === accountId || t.toAccountId === accountId;
            if (!isRelated) return;
            const addCandidate = (raw?: string) => {
                const clean = (raw || '').trim();
                if (clean && clean.toLowerCase() !== 'post bank' && clean.toLowerCase() !== 'loan' && !subcatMap.has(clean.toLowerCase())) {
                    subcatMap.set(clean.toLowerCase(), clean);
                }
            };
            if (t.isSubFundTransfer) {
                if (t.fromSubcategory) addCandidate(t.fromSubcategory);
                if (t.toSubcategory) addCandidate(t.toSubcategory);
            } else {
                if (t.subcategory) addCandidate(t.subcategory);
                else if (t.category && t.category.trim().toLowerCase() !== 'post bank') addCandidate(t.category);
                if (Array.isArray(t.items)) {
                    t.items.forEach(item => {
                        if (item?.subcategory) addCandidate(item.subcategory);
                        else if (item?.category && item.category.trim().toLowerCase() !== 'post bank') addCandidate(item.category);
                    });
                }
            }
        });
    }

    const postBankSubcategories = Array.from(subcatMap.values());

    const combinedPostBankCategories = postBankSubcategories.length > 0 
        ? postBankSubcategories
        : Array.from(new Set([
            ...bankExpenseCategories.map(c => c.name?.trim()).filter(Boolean), 
            ...incomeCategories.map(c => c.name?.trim()).filter(Boolean)
        ])).filter(name => name && name.toLowerCase() !== 'post bank');

    const staffClubCanonicalName =
        combinedPostBankCategories.find(name => name.trim().toLowerCase().includes("staff club")) ||
        "Staff Club Accounts";

    const resolveParentMainCategory = (catName: string): string | undefined => {
        const lower = catName.trim().toLowerCase();
        // 1. Check local override first
        const localOverride = localParentOverrides[lower];
        if (localOverride) {
            if (localOverride === "__MAIN__" || localOverride.trim().toLowerCase() === lower) {
                return undefined;
            }
            const matchedCanonical = combinedPostBankCategories.find(
                c => c.trim().toLowerCase() === localOverride.trim().toLowerCase()
            );
            return matchedCanonical;
        }
        // 2. Check Firestore subcategory.parentCategory
        const fsParent = firestoreParentMap.get(lower);
        if (fsParent) {
            if (fsParent === "__MAIN__" || fsParent.trim().toLowerCase() === lower) {
                return undefined;
            }
            const matchedCanonical = combinedPostBankCategories.find(
                c => c.trim().toLowerCase() === fsParent.trim().toLowerCase()
            );
            return matchedCanonical;
        }
        // 3. Default grouping for known Staff Club sub-categories (Jayaram Treatment, SLR Retirement - Jan 2026, Onam Celebration 2026)
        if (
            lower !== staffClubCanonicalName.trim().toLowerCase() &&
            combinedPostBankCategories.some(c => c.trim().toLowerCase() === staffClubCanonicalName.trim().toLowerCase()) &&
            DEFAULT_STAFF_CLUB_CHILD_PATTERNS.some(pattern => lower.includes(pattern))
        ) {
            return staffClubCanonicalName;
        }
        return undefined;
    };

    const postBankAccordionData = isPostBank ? combinedPostBankCategories.map(cat => {
        const normCat = cat.trim().toLowerCase();

        const getTxMatchAmount = (t: Transaction): { matched: boolean; amount: number; subFundRole?: 'credit' | 'debit' } => {
            if (!t) return { matched: false, amount: 0 };
            const isRelated = t.accountId === accountId || t.fromAccountId === accountId || t.toAccountId === accountId;
            if (!isRelated) return { matched: false, amount: 0 };

            if (t.isSubFundTransfer) {
                const fromSub = (t.fromSubcategory || '').trim().toLowerCase();
                const toSub = (t.toSubcategory || '').trim().toLowerCase();
                if (toSub === normCat) {
                    return { matched: true, amount: Number(t.amount) || 0, subFundRole: 'credit' };
                }
                if (fromSub === normCat) {
                    return { matched: true, amount: Number(t.amount) || 0, subFundRole: 'debit' };
                }
                return { matched: false, amount: 0 };
            }

            if (Array.isArray(t.items) && t.items.length > 0 && t.type === 'expense' && t.accountId === accountId) {
                const matchingItems = t.items.filter(item => {
                    const iSub = (item?.subcategory || '').trim().toLowerCase();
                    const iCat = (item?.category || '').trim().toLowerCase();
                    return iSub === normCat || iCat === normCat;
                });
                if (matchingItems.length > 0) {
                    const sum = matchingItems.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
                    return { matched: true, amount: sum };
                }
            }

            const tSub = (t.subcategory || '').trim().toLowerCase();
            const tCat = (t.category || '').trim().toLowerCase();
            if (tSub === normCat || tCat === normCat) {
                return { matched: true, amount: Number(t.amount) || 0 };
            }

            if (!tSub && (t.description || '').toLowerCase().includes(normCat)) {
                return { matched: true, amount: Number(t.amount) || 0 };
            }

            return { matched: false, amount: 0 };
        };

        const filteredTxs = transactions
            .map(t => ({ tx: t, match: getTxMatchAmount(t) }))
            .filter(entry => entry.match.matched)
            .sort((a, b) => {
                const dateA = a.tx.date ? new Date(a.tx.date).getTime() : 0;
                const dateB = b.tx.date ? new Date(b.tx.date).getTime() : 0;
                return dateA - dateB;
            });

        let runningBalance = 0, creditTotal = 0, debitTotal = 0, externalCreditTotal = 0, externalDebitTotal = 0;
        const txsWithDetails = filteredTxs.map(({ tx: t, match }) => {
            const matchedAmt = match.amount;
            let credit = 0, debit = 0, effect = 0;
            if (match.subFundRole === 'credit') {
                credit = matchedAmt;
                effect = matchedAmt;
            } else if (match.subFundRole === 'debit') {
                debit = matchedAmt;
                effect = -matchedAmt;
            } else if (t.type === 'income' && t.accountId === accountId) {
                credit = matchedAmt;
                effect = matchedAmt;
                externalCreditTotal += credit;
            } else if (t.type === 'expense' && t.accountId === accountId) {
                debit = matchedAmt;
                effect = -matchedAmt;
                externalDebitTotal += debit;
            } else if (t.type === 'transfer') {
                if (t.toAccountId === accountId) {
                    credit = matchedAmt;
                    effect = matchedAmt;
                    externalCreditTotal += credit;
                }
                if (t.fromAccountId === accountId) {
                    debit = matchedAmt;
                    effect = -matchedAmt;
                    externalDebitTotal += debit;
                }
            }
            creditTotal += credit; debitTotal += debit; runningBalance += effect;
            return { ...t, credit: credit || null, debit: debit || null, balance: runningBalance };
        });
        return {
            name: cat,
            parentCategory: resolveParentMainCategory(cat),
            totalCredit: creditTotal,
            totalDebit: debitTotal,
            externalCreditTotal,
            externalDebitTotal,
            balance: creditTotal - debitTotal,
            transactions: txsWithDetails.reverse()
        };
    }) : [];

    // Ensure no two-level chain occurs (if parent itself has a parent, treat parent as top-level)
    const mainCategoryNamesSet = new Set(
        postBankAccordionData
            .filter(item => !item.parentCategory)
            .map(item => item.name.trim().toLowerCase())
    );

    const normalizedAccordionData = postBankAccordionData.map(item => {
        if (
            item.parentCategory &&
            !mainCategoryNamesSet.has(item.parentCategory.trim().toLowerCase())
        ) {
            return { ...item, parentCategory: undefined };
        }
        return item;
    });

    const postBankGroupedData = isPostBank
        ? normalizedAccordionData
              .filter(item => !item.parentCategory)
              .map(mainCat => {
                  const children = normalizedAccordionData.filter(
                      c =>
                          c.parentCategory &&
                          c.parentCategory.trim().toLowerCase() === mainCat.name.trim().toLowerCase()
                  );
                  const hasChildren = children.length > 0;
                  const memberNamesLower = new Set([
                      mainCat.name.trim().toLowerCase(),
                      ...children.map(c => c.name.trim().toLowerCase()),
                  ]);

                  // Calculate intra-group internal transfers so settling between a Main Category and its own Sub-Category does not inflate the Main Category group Credit/Debit
                  let intraGroupTransferTotal = 0;
                  if (hasChildren) {
                      transactions.forEach(t => {
                          if (!t || !t.isSubFundTransfer) return;
                          const isRelated =
                              t.accountId === accountId ||
                              t.fromAccountId === accountId ||
                              t.toAccountId === accountId;
                          if (!isRelated) return;
                          const fromSub = (t.fromSubcategory || "").trim().toLowerCase();
                          const toSub = (t.toSubcategory || "").trim().toLowerCase();
                          if (memberNamesLower.has(fromSub) && memberNamesLower.has(toSub)) {
                              intraGroupTransferTotal += Number(t.amount) || 0;
                          }
                      });
                  }

                  const rawGroupCredit =
                      mainCat.totalCredit + children.reduce((s, c) => s + c.totalCredit, 0);
                  const rawGroupDebit =
                      mainCat.totalDebit + children.reduce((s, c) => s + c.totalDebit, 0);

                  const groupCredit = Math.max(0, rawGroupCredit - intraGroupTransferTotal);
                  const groupDebit = Math.max(0, rawGroupDebit - intraGroupTransferTotal);
                  const groupBalance =
                      mainCat.balance + children.reduce((s, c) => s + c.balance, 0);

                  return {
                      ...mainCat,
                      hasChildren,
                      children,
                      groupCredit,
                      groupDebit,
                      groupBalance,
                  };
              })
        : [];

    const totalPostBankCredit = normalizedAccordionData.reduce((sum, cat) => sum + cat.externalCreditTotal, 0);
    const totalPostBankDebit = normalizedAccordionData.reduce((sum, cat) => sum + cat.externalDebitTotal, 0);
    const totalPostBankBalance = normalizedAccordionData.reduce((sum, cat) => sum + cat.balance, 0);

    return {
        allTimeInflow, allTimeOutflow, closingBalance,
        prevBal, currentInflow, currentOutflow, monthClosingBalance,
        incomeSum, expenseSum, totalLoanInflow, totalLoanOutflow,
        allAccountIncomeDetails, allAccountExpenseDetails, totalTransferCredit, totalTransferDebit,
        postBankAccordionData: normalizedAccordionData,
        postBankGroupedData,
        totalPostBankCredit, totalPostBankDebit, totalPostBankBalance
    };
  }, [isPrimaryReport, accountId, accountName, transactions, categories, monthStart, monthEnd, isPostBank, localParentOverrides]);

  const monthlyTransactions = useMemo(() => {
    return transactions.filter(t => {
        if (!t || !t.date) return false;
        const d = new Date(t.date);
        return isValid(d) && isWithinInterval(d, { start: monthStart, end: monthEnd });
    });
  }, [transactions, monthStart, monthEnd]);

  const { monthlyLoanReport, monthlyTransferSummary } = useMemo(() => {
    const report = {
        totalLoanTaken: 0, totalLoanGiven: 0, totalRepaymentMade: 0, totalRepaymentReceived: 0,
        totalSBILoan: 0, totalSBIRepayment: 0, totalSBICashback: 0, totalSBICharges: 0,
        loanTakenMap: {} as Record<string, number>, loanGivenMap: {} as Record<string, number>,
        repaymentMadeMap: {} as Record<string, number>, repaymentReceivedMap: {} as Record<string, number>,
        sbiLoanTransactions: [] as AggregatedEntry[], sbiRepaymentTransactions: [] as AggregatedEntry[],
        sbiCashbackTransactions: [] as AggregatedEntry[], sbiChargesTransactions: [] as AggregatedEntry[],
    };

    let totalTransferOut = 0;
    const transferOutMap: Record<string, number> = {};
    let totalTransferIn = 0;
    const transferInMap: Record<string, number> = {};

    const isInEcosystem = (accId?: string) => accId === primaryAccount?.id || accId === 'cash-wallet' || accId === 'digital-wallet' || (accId && creditCardIds.has(accId));

    loans.forEach(loan => {
        if (!loan || !loan.personName) return;
        const lower = loan.personName.trim().toLowerCase();
        if (lower.includes('sbi credit card') || creditCardNames.has(lower)) return;
        (loan.transactions || []).forEach(tx => {
            if (!tx || !tx.date) return;
            const d = new Date(tx.date);
            if (isValid(d) && isWithinInterval(d, { start: monthStart, end: monthEnd })) {
                if (isPrimaryReport && isInEcosystem(tx.accountId)) {
                    if (loan.type === 'taken') {
                        if (tx.type === 'loan') { report.totalLoanTaken += tx.amount; report.loanTakenMap[loan.personName] = (report.loanTakenMap[loan.personName] || 0) + tx.amount; }
                        else { report.totalRepaymentMade += tx.amount; report.repaymentMadeMap[loan.personName] = (report.repaymentMadeMap[loan.personName] || 0) + tx.amount; }
                    } else {
                        if (tx.type === 'loan') { report.totalLoanGiven += tx.amount; report.loanGivenMap[loan.personName] = (report.loanGivenMap[loan.personName] || 0) + tx.amount; }
                        else { report.totalRepaymentReceived += tx.amount; report.repaymentReceivedMap[loan.personName] = (report.repaymentReceivedMap[loan.personName] || 0) + tx.amount; }
                    }
                }
            }
        });
    });

    monthlyTransactions.forEach(t => {
        if (!t) return;
        const isSBIAccount = t.accountId === sbiCardId || t.fromAccountId === sbiCardId || t.toAccountId === sbiCardId;
        if (isSBIAccount && isPrimaryReport) {
            const isSBICashback = t.type === 'transfer' && t.toAccountId === sbiCardId && t.fromAccountId === 'cashback-source';
            const isSBIRepayment = t.type === 'transfer' && t.toAccountId === sbiCardId && t.fromAccountId !== 'cashback-source' && !creditCardIds.has(t.fromAccountId!);
            const isSBICharge = t.type === 'expense' && t.accountId === sbiCardId && (t.category?.toLowerCase()?.includes('charge') || t.category?.toLowerCase()?.includes('bank charge'));
            const isSBILoanSpending = (t.type === 'expense' && t.accountId === sbiCardId && !isSBICharge) || (t.type === 'transfer' && t.fromAccountId === sbiCardId);

            if (isSBILoanSpending) { report.totalSBILoan += t.amount; report.sbiLoanTransactions.push({ name: t.description || 'Card Usage', amount: t.amount }); }
            else if (isSBIRepayment) { report.totalSBIRepayment += t.amount; report.sbiRepaymentTransactions.push({ name: t.description || 'Repayment', amount: t.amount }); }
            else if (isSBICashback) { report.totalSBICashback += t.amount; report.sbiCashbackTransactions.push({ name: t.description || 'Cashback', amount: t.amount }); }
            else if (isSBICharge) { report.totalSBICharges += t.amount; report.sbiChargesTransactions.push({ name: t.description || 'Bank Charge', amount: t.amount }); }
        }
        
        if (t.type === 'transfer' && isInEcosystem(t.fromAccountId) && !isInEcosystem(t.toAccountId) && !t.loanTransactionId) {
            const target = accounts.find(a => a.id === t.toAccountId);
            if (target) { 
                totalTransferOut += t.amount; 
                transferOutMap[target.name] = (transferOutMap[target.name] || 0) + t.amount;
            }
        }
        if (t.type === 'transfer' && !isInEcosystem(t.fromAccountId) && isInEcosystem(t.toAccountId) && !t.loanTransactionId) {
            const source = accounts.find(a => a.id === t.fromAccountId);
            if (source) {
                totalTransferIn += t.amount;
                transferInMap[source.name] = (transferInMap[source.name] || 0) + t.amount;
            }
        }
    });

    const sortEntries = (map: Record<string, number>) => Object.entries(map).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
    const aggregateDetails = (map: Record<string, number>) => {
        const aggregated: Record<string, number> = {};
        Object.entries(map).forEach(([name, amount]) => {
            aggregated[name] = (aggregated[name] || 0) + amount;
        });
        return Object.entries(aggregated).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
    };

    return {
        monthlyLoanReport: { ...report, loanTakenTransactions: sortEntries(report.loanTakenMap), loanGivenTransactions: sortEntries(report.loanGivenMap), repaymentMadeTransactions: sortEntries(report.repaymentMadeMap), repaymentReceivedTransactions: sortEntries(report.repaymentReceivedMap) },
        monthlyTransferSummary: { 
            total: totalTransferOut, 
            details: aggregateDetails(transferOutMap),
            totalIn: totalTransferIn,
            detailsIn: aggregateDetails(transferInMap)
        }
    };
  }, [loans, monthlyTransactions, isPrimaryReport, sbiCardId, creditCardIds, creditCardNames, primaryAccount, accounts, monthStart, monthEnd]);

  const monthlyReport = useMemo(() => {
    const data: ReportData = { totalIncome: 0, totalExpense: 0, incomeByCategory: {}, expenseByCategory: {}, regularExpenseByCategory: {}, occasionalExpenseByCategory: {}, totalRegularExpense: 0, totalOccasionalExpense: 0, totalIncomeBudget: 0, totalExpenseBudget: 0, totalRegularBudget: 0, totalOccasionalBudget: 0 };
    const bankExpenseNames = new Set(categories.filter(c => c && c.type === 'bank-expense').map(c => c.name));
    
    monthlyTransactions.forEach(t => {
        if (!t) return;
        let include = (isPrimaryReport && (t.accountId === accountId || t.paymentMethod === 'cash' || t.paymentMethod === 'digital' || (t.accountId && creditCardIds.has(t.accountId))));
        if (!include) return;
        if (t.type === 'income') {
            const cat = t.category || "Uncategorized";
            const sub = t.subcategory || "Unspecified";
            data.totalIncome += t.amount;
            if (!data.incomeByCategory[cat]) data.incomeByCategory[cat] = { total: 0, budget: 0, subcategories: {} };
            data.incomeByCategory[cat].total += t.amount;
            data.incomeByCategory[cat].subcategories[sub] = (data.incomeByCategory[cat].subcategories[sub] || 0) + t.amount;
        } else if (t.type === 'expense') {
            const entries = (t.items && t.items.length > 0)
                ? t.items.map(item => ({
                    cat: item.category || (item.categoryId ? categories.find(c => c && c.id === item.categoryId)?.name : undefined) || "Uncategorized",
                    sub: item.subcategory || "Unspecified",
                    amount: Number(item.amount) || 0,
                  }))
                : [{
                    cat: t.category || (t.categoryId ? categories.find(c => c && c.id === t.categoryId)?.name : undefined) || "Uncategorized",
                    sub: t.subcategory || "Unspecified",
                    amount: Number(t.amount) || 0,
                  }];

            entries.forEach(({ cat, sub, amount }) => {
                data.totalExpense += amount;
                if (!data.expenseByCategory[cat]) data.expenseByCategory[cat] = { total: 0, budget: 0, subcategories: {} };
                data.expenseByCategory[cat].total += amount;
                data.expenseByCategory[cat].subcategories[sub] = (data.expenseByCategory[cat].subcategories[sub] || 0) + amount;
                if (t.frequency === 'occasional') {
                    data.totalOccasionalExpense += amount;
                    if (!data.occasionalExpenseByCategory[cat]) data.occasionalExpenseByCategory[cat] = { total: 0, budget: 0, subcategories: {} };
                    data.occasionalExpenseByCategory[cat].total += amount;
                    data.occasionalExpenseByCategory[cat].subcategories[sub] = (data.occasionalExpenseByCategory[cat].subcategories[sub] || 0) + amount;
                } else {
                    data.totalRegularExpense += amount;
                    if (!data.regularExpenseByCategory[cat]) data.regularExpenseByCategory[cat] = { total: 0, budget: 0, subcategories: {} };
                    data.regularExpenseByCategory[cat].total += amount;
                    data.regularExpenseByCategory[cat].subcategories[sub] = (data.regularExpenseByCategory[cat].subcategories[sub] || 0) + amount;
                }
            });
        }
    });

    categories.forEach(cat => {
        if (!cat) return;
        const regB = (cat.subcategories || []).filter(s => s.frequency === 'monthly').reduce((s, b) => s + (b.amount || 0), 0);
        const occB = (cat.subcategories || []).filter(s => s.frequency === 'occasional' && s.selectedMonths?.includes(currentMonthName)).reduce((s, b) => s + (b.amount || 0), 0);
        const totB = regB + occB;
        if (cat.type === 'expense') {
            if (totB > 0) {
                if (!data.regularExpenseByCategory[cat.name]) data.regularExpenseByCategory[cat.name] = { total: 0, budget: 0, subcategories: {} };
                data.regularExpenseByCategory[cat.name].budget = totB;
                data.totalRegularBudget += totB;
            }
            data.totalExpenseBudget += totB;
        } else if (cat.type === 'income') {
            if (data.incomeByCategory[cat.name]) data.incomeByCategory[cat.name].budget = totB;
            data.totalIncomeBudget += totB;
        }
    });
    return data;
  }, [monthlyTransactions, isPrimaryReport, accountId, creditCardIds, categories, currentMonthName]);

  if (!isPrimaryReport && accountId && secondaryAccountSummary) {
    const s = secondaryAccountSummary;
    return (
      <div className="space-y-6">
        <Card className="border bg-card">
          <CardHeader className="pb-3 border-b bg-muted/20">
            <CardTitle className="text-base font-semibold flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <BookText className="h-4 w-4" />
              </div>
              <span>{accountName} All-Time Account Summary</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Total All-Time Inflow</p>
                <p className="text-xl font-bold font-mono tabular-nums text-green-600">{formatCurrency(s.allTimeInflow)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Total All-Time Outflow</p>
                <p className="text-xl font-bold font-mono tabular-nums text-red-600">-{formatCurrency(s.allTimeOutflow)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Current Account Balance</p>
                <p className={cn("text-xl font-bold font-mono tabular-nums", s.closingBalance >= 0 ? "text-primary" : "text-red-600")}>{formatCurrency(s.closingBalance)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border bg-card">
          <CardHeader className="pb-3 border-b bg-muted/20">
            <CardTitle className="text-base font-semibold flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <Landmark className="h-4 w-4" />
              </div>
              <span>{accountName} Monthly Statement Summary</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Previous Balance</p>
                <p className="text-xl font-bold font-mono tabular-nums">{formatCurrency(s.prevBal)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Monthly Inflow</p>
                <p className="text-xl font-bold font-mono tabular-nums text-green-600">+{formatCurrency(s.currentInflow)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Monthly Outflow</p>
                <p className="text-xl font-bold font-mono tabular-nums text-red-600">-{formatCurrency(s.currentOutflow)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Closing Balance</p>
                <p className={cn("text-xl font-bold font-mono tabular-nums", s.monthClosingBalance >= 0 ? "text-primary" : "text-red-600")}>{formatCurrency(s.monthClosingBalance)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2 items-start">
            <Card className="border bg-card">
                <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Income Details (All Time)</CardTitle></CardHeader>
                <CardContent className="pt-3">
                    <Table>
                        <TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {Object.entries(s.allAccountIncomeDetails).sort(([,a],[,b]) => b - a).map(([name, amount]) => (
                                <TableRow key={name}><TableCell className="font-medium">{name}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(amount)}</TableCell></TableRow>
                            ))}
                            {s.totalTransferCredit > 0 && (
                                <TableRow>
                                    <TableCell className="font-medium">Transfer Credit</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600">
                                        {formatCurrency(s.totalTransferCredit)}
                                        <span className="text-[11px] block font-sans font-normal text-muted-foreground text-right">Loan credit is not considered</span>
                                    </TableCell>
                                </TableRow>
                            )}
                            {Object.keys(s.allAccountIncomeDetails).length === 0 && s.totalTransferCredit === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground text-xs italic">No income records.</TableCell></TableRow>}
                        </TableBody>
                        <TableFooter>
                            <TableRow className="bg-muted/40">
                                <TableCell className="font-bold">Grand Total</TableCell>
                                <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(s.incomeSum)}</TableCell>
                            </TableRow>
                        </TableFooter>
                    </Table>
                </CardContent>
            </Card>

            <Card className="border bg-card">
                <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Expense Details (All Time)</CardTitle></CardHeader>
                <CardContent className="pt-3">
                    <Table>
                        <TableHeader><TableRow><TableHead>Category</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                        <TableBody>
                            {Object.entries(s.allAccountExpenseDetails).sort(([,a],[,b]) => b - a).map(([name, amount]) => (
                                <TableRow key={name}><TableCell className="font-medium">{name}</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(amount)}</TableCell></TableRow>
                            ))}
                            {s.totalTransferDebit > 0 && (
                                <TableRow>
                                    <TableCell className="font-medium">Transfer Debit</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600">
                                        {formatCurrency(s.totalTransferDebit)}
                                        <span className="text-[11px] block font-sans font-normal text-muted-foreground text-right">Loan debit is not considered</span>
                                    </TableCell>
                                </TableRow>
                            )}
                            {Object.keys(s.allAccountExpenseDetails).length === 0 && s.totalTransferDebit === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground text-xs italic">No expense records.</TableCell></TableRow>}
                        </TableBody>
                        <TableFooter>
                            <TableRow className="bg-muted/40">
                                <TableCell className="font-bold">Grand Total</TableCell>
                                <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(s.expenseSum)}</TableCell>
                            </TableRow>
                        </TableFooter>
                    </Table>
                </CardContent>
            </Card>
        </div>

        <Card className="border bg-card">
            <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Abstract</CardTitle><CardDescription className="text-xs">High-level financial summary of this account.</CardDescription></CardHeader>
            <CardContent className="pt-3">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>Description</TableHead>
                            <TableHead className="text-right">Credit</TableHead>
                            <TableHead className="text-right">Debit</TableHead>
                            <TableHead className="text-right">Balance</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        <TableRow>
                            <TableCell className="text-xs font-medium">Total Income Details (All Time)</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(s.incomeSum)}</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-muted-foreground">-</TableCell>
                            <TableCell className="text-right font-mono tabular-nums">{formatCurrency(s.incomeSum)}</TableCell>
                        </TableRow>
                        <TableRow>
                            <TableCell className="text-xs font-medium">Total Expense Details (All Time)</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-muted-foreground">-</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(s.expenseSum)}</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-red-600">-{formatCurrency(s.expenseSum)}</TableCell>
                        </TableRow>
                        <TableRow>
                            <TableCell className="text-xs font-medium">Total Loan Details (All Time)</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(s.totalLoanInflow)}</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(s.totalLoanOutflow)}</TableCell>
                            <TableCell className={cn("text-right font-mono tabular-nums", (s.totalLoanInflow - s.totalLoanOutflow) < 0 && "text-red-600")}>{formatCurrency(s.totalLoanInflow - s.totalLoanOutflow)}</TableCell>
                        </TableRow>
                    </TableBody>
                    <TableFooter>
                        <TableRow className="bg-muted/40">
                            <TableCell className="font-bold">Total</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(s.allTimeInflow)}</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(s.allTimeOutflow)}</TableCell>
                            <TableCell className={cn("text-right font-mono tabular-nums font-bold", s.closingBalance < 0 ? "text-red-600" : "text-primary")}>{formatCurrency(s.closingBalance)}</TableCell>
                        </TableRow>
                    </TableFooter>
                </Table>
            </CardContent>
        </Card>

        {isPostBank && (
            <Card className="border bg-card">
                <CardHeader className="pb-3 border-b bg-muted/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                        <CardTitle className="text-base font-semibold">Post Bank Category Breakdown (All Time)</CardTitle>
                        <CardDescription className="text-xs">Passbook status of all main categories and nested sub-categories within the Post Bank account.</CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5"
                            onClick={() => openGroupingDialog(s.postBankAccordionData)}
                        >
                            <FolderTree className="h-3.5 w-3.5 text-primary" />
                            Group Sub-Categories
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs gap-1.5"
                            onClick={() => openSettleSubFundDialog(undefined, s.postBankAccordionData)}
                        >
                            <ArrowRightLeft className="h-3.5 w-3.5 text-primary" />
                            Move / Settle Sub-Fund
                        </Button>
                    </div>
                </CardHeader>
                <CardContent className="pt-4">
                    
                    {/* Post Bank Sub-Funds Summary */}
                    <div className="mb-6">
                       <h4 className="text-xs font-semibold text-green-600 border-b pb-2 mb-2">Income &amp; Sub-Fund Categories Summary</h4>
                       <Table className="text-xs">
                           <TableHeader>
                               <TableRow>
                                   <TableHead>Category / Sub-Category</TableHead>
                                   <TableHead className="text-right">Credit</TableHead>
                                   <TableHead className="text-right">Debit</TableHead>
                                   <TableHead className="text-right">Balance</TableHead>
                                   <TableHead className="text-right w-[85px]">Action</TableHead>
                               </TableRow>
                           </TableHeader>
                           <TableBody>
                              {s.postBankGroupedData.map(group => {
                                 if (!group.hasChildren) {
                                    const isZeroBal = Math.abs(group.balance) < 0.01;
                                    const isMainStaffClub = group.name.trim().toLowerCase().includes("staff club");
                                    return (
                                        <TableRow key={group.name} className={cn(isZeroBal && "text-muted-foreground")}>
                                            <TableCell className={cn("font-medium", isZeroBal && "text-muted-foreground")}>{group.name}</TableCell>
                                            <TableCell className={cn("text-right font-mono tabular-nums", isZeroBal ? "text-muted-foreground" : "text-green-600")}>{formatCurrency(group.totalCredit)}</TableCell>
                                            <TableCell className={cn("text-right font-mono tabular-nums", isZeroBal ? "text-muted-foreground" : "text-red-600")}>{formatCurrency(group.totalDebit)}</TableCell>
                                            <TableCell className={cn(
                                                "text-right font-mono tabular-nums font-medium",
                                                isZeroBal ? "text-muted-foreground" : group.balance < 0 ? "text-red-600 font-semibold" : "text-green-600 font-semibold"
                                            )}>
                                                {formatCurrency(group.balance)}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                {isZeroBal ? (
                                                    <span className="text-[11px] text-muted-foreground">Settled</span>
                                                ) : (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className={cn(
                                                            "h-6 px-2 text-[11px] gap-1",
                                                            group.balance < 0
                                                                ? "text-red-600 hover:text-red-700 hover:bg-red-500/10"
                                                                : isMainStaffClub
                                                                ? "text-primary hover:bg-primary/10"
                                                                : "text-green-600 hover:text-green-700 hover:bg-green-500/10"
                                                        )}
                                                        onClick={() => openSettleSubFundDialog(group, s.postBankAccordionData)}
                                                    >
                                                        <ArrowRightLeft className="h-3 w-3" />
                                                        {isMainStaffClub ? "Move" : "Settle"}
                                                    </Button>
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    );
                                 }

                                 const isGroupZero = Math.abs(group.groupBalance) < 0.01;
                                 const isDirectZero = Math.abs(group.balance) < 0.01;
                                 const isCollapsed = !!collapsedMainGroups[group.name];

                                 return (
                                    <React.Fragment key={group.name}>
                                        {/* Parent Main Category Header Row */}
                                        <TableRow className={cn("bg-muted/30", isGroupZero && "text-muted-foreground")}>
                                            <TableCell className={cn("font-semibold", isGroupZero && "text-muted-foreground")}>
                                                <button
                                                    type="button"
                                                    onClick={() => toggleMainGroupCollapse(group.name)}
                                                    className="inline-flex items-center gap-1.5 text-left hover:underline"
                                                >
                                                    {isCollapsed ? (
                                                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                                    ) : (
                                                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                                    )}
                                                    <span>{group.name}</span>
                                                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                                        {group.children.length} sub-{group.children.length === 1 ? "category" : "categories"}
                                                    </span>
                                                </button>
                                            </TableCell>
                                            <TableCell className={cn("text-right font-mono tabular-nums font-semibold", isGroupZero ? "text-muted-foreground" : "text-green-600")}>
                                                {formatCurrency(group.groupCredit)}
                                            </TableCell>
                                            <TableCell className={cn("text-right font-mono tabular-nums font-semibold", isGroupZero ? "text-muted-foreground" : "text-red-600")}>
                                                {formatCurrency(group.groupDebit)}
                                            </TableCell>
                                            <TableCell className={cn(
                                                "text-right font-mono tabular-nums font-bold",
                                                isGroupZero ? "text-muted-foreground" : group.groupBalance < 0 ? "text-red-600" : "text-green-600"
                                            )}>
                                                {formatCurrency(group.groupBalance)}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <span className="text-[10px] font-medium text-muted-foreground">
                                                    {isGroupZero ? "Settled" : "Main Total"}
                                                </span>
                                            </TableCell>
                                        </TableRow>

                                        {/* Nested Direct Main Account Row + Sub-Category Rows */}
                                        {!isCollapsed && (
                                            <>
                                                <TableRow className={cn("bg-background/60", isDirectZero && "text-muted-foreground")}>
                                                    <TableCell className={cn("pl-7 text-[11px]", isDirectZero ? "text-muted-foreground" : "text-foreground/90")}>
                                                        <span className="text-muted-foreground mr-1.5">↳</span>
                                                        {group.name} <span className="text-[10px] text-muted-foreground">(Direct)</span>
                                                    </TableCell>
                                                    <TableCell className={cn("text-right font-mono tabular-nums text-[11px]", isDirectZero ? "text-muted-foreground" : "text-green-600")}>
                                                        {formatCurrency(group.totalCredit)}
                                                    </TableCell>
                                                    <TableCell className={cn("text-right font-mono tabular-nums text-[11px]", isDirectZero ? "text-muted-foreground" : "text-red-600")}>
                                                        {formatCurrency(group.totalDebit)}
                                                    </TableCell>
                                                    <TableCell className={cn(
                                                        "text-right font-mono tabular-nums text-[11px] font-medium",
                                                        isDirectZero ? "text-muted-foreground" : group.balance < 0 ? "text-red-600 font-semibold" : "text-green-600 font-semibold"
                                                    )}>
                                                        {formatCurrency(group.balance)}
                                                    </TableCell>
                                                    <TableCell className="text-right">
                                                        {isDirectZero ? (
                                                            <span className="text-[11px] text-muted-foreground">Settled</span>
                                                        ) : (
                                                            <Button
                                                                type="button"
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-6 px-2 text-[11px] gap-1 text-primary hover:bg-primary/10"
                                                                onClick={() => openSettleSubFundDialog(group, s.postBankAccordionData)}
                                                            >
                                                                <ArrowRightLeft className="h-3 w-3" />
                                                                Move
                                                            </Button>
                                                        )}
                                                    </TableCell>
                                                </TableRow>

                                                {group.children.map(child => {
                                                    const isChildZero = Math.abs(child.balance) < 0.01;
                                                    return (
                                                        <TableRow key={`${group.name}-${child.name}`} className={cn("bg-background/60", isChildZero && "text-muted-foreground")}>
                                                            <TableCell className={cn("pl-7 text-[11px]", isChildZero ? "text-muted-foreground" : "font-medium")}>
                                                                <span className="text-muted-foreground mr-1.5">↳</span>
                                                                {child.name}
                                                            </TableCell>
                                                            <TableCell className={cn("text-right font-mono tabular-nums text-[11px]", isChildZero ? "text-muted-foreground" : "text-green-600")}>
                                                                {formatCurrency(child.totalCredit)}
                                                            </TableCell>
                                                            <TableCell className={cn("text-right font-mono tabular-nums text-[11px]", isChildZero ? "text-muted-foreground" : "text-red-600")}>
                                                                {formatCurrency(child.totalDebit)}
                                                            </TableCell>
                                                            <TableCell className={cn(
                                                                "text-right font-mono tabular-nums text-[11px] font-medium",
                                                                isChildZero ? "text-muted-foreground" : child.balance < 0 ? "text-red-600 font-semibold" : "text-green-600 font-semibold"
                                                            )}>
                                                                {formatCurrency(child.balance)}
                                                            </TableCell>
                                                            <TableCell className="text-right">
                                                                {isChildZero ? (
                                                                    <span className="text-[11px] text-muted-foreground">Settled</span>
                                                                ) : (
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        className={cn(
                                                                            "h-6 px-2 text-[11px] gap-1",
                                                                            child.balance < 0
                                                                                ? "text-red-600 hover:text-red-700 hover:bg-red-500/10"
                                                                                : "text-green-600 hover:text-green-700 hover:bg-green-500/10"
                                                                        )}
                                                                        onClick={() => openSettleSubFundDialog(child, s.postBankAccordionData)}
                                                                        title={
                                                                            child.balance < 0
                                                                                ? `Move ${formatCurrency(Math.abs(child.balance))} from ${group.name} to settle ${child.name}`
                                                                                : `Move ${formatCurrency(child.balance)} from ${child.name} to ${group.name}`
                                                                        }
                                                                    >
                                                                        <ArrowRightLeft className="h-3 w-3" />
                                                                        Settle
                                                                    </Button>
                                                                )}
                                                            </TableCell>
                                                        </TableRow>
                                                    );
                                                })}
                                            </>
                                        )}
                                    </React.Fragment>
                                 );
                              })}
                           </TableBody>
                       </Table>
                    </div>

                    <div className="mb-5 rounded-lg border bg-muted/30 px-4 py-2.5">
                        <Table>
                            <TableFooter>
                                <TableRow className="bg-transparent border-0 hover:bg-transparent">
                                    <TableCell className="font-semibold text-sm p-1">Section Total (All Categories)</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold text-sm p-1">{formatCurrency(s.totalPostBankCredit)}</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold text-sm p-1">{formatCurrency(s.totalPostBankDebit)}</TableCell>
                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold text-sm p-1", Math.abs(s.totalPostBankBalance) < 0.01 ? "text-muted-foreground" : s.totalPostBankBalance < 0 ? "text-red-600" : "text-primary")}>{formatCurrency(s.totalPostBankBalance)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </div>
                    <Accordion type="single" collapsible className="w-full">
                        {s.postBankGroupedData.map((group, idx) => {
                            const renderPassbookTable = (cat: (typeof s.postBankAccordionData)[number]) => {
                                const isZeroBal = Math.abs(cat.balance) < 0.01;
                                return (
                                    <div className="p-3 bg-muted/20 rounded-lg border">
                                        <Table className="text-xs">
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead>Date</TableHead>
                                                    <TableHead>Description</TableHead>
                                                    <TableHead className="text-right">Credit</TableHead>
                                                    <TableHead className="text-right">Debit</TableHead>
                                                    <TableHead className="text-right">Balance</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {cat.transactions.map((tx, i) => (
                                                    <TableRow key={tx.id || i}>
                                                        <TableCell className="tabular-nums">{tx.date ? format(new Date(tx.date), 'dd/MM/yy') : ''}</TableCell>
                                                        <TableCell>
                                                            <div className="flex items-center justify-between gap-2">
                                                                <div>
                                                                    <span>{tx.description || ''}</span>
                                                                    {tx.isSubFundTransfer && (
                                                                        <span className="ml-1.5 inline-flex items-center rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                                                            Sub-Fund Move ({tx.fromSubcategory} → {tx.toSubcategory})
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {tx.isSubFundTransfer && tx.id && (
                                                                    <Button
                                                                        type="button"
                                                                        variant="ghost"
                                                                        size="sm"
                                                                        className="h-6 px-1.5 text-muted-foreground hover:text-red-600"
                                                                        disabled={deletingSubFundTxId === tx.id}
                                                                        onClick={() => handleDeleteSubFundMove(tx.id)}
                                                                        title="Undo / remove this internal sub-fund settlement"
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                )}
                                                            </div>
                                                        </TableCell>
                                                        <TableCell className="text-right font-mono tabular-nums text-green-600">{tx.credit ? formatCurrency(tx.credit) : ''}</TableCell>
                                                        <TableCell className="text-right font-mono tabular-nums text-red-600">{tx.debit ? formatCurrency(tx.debit) : ''}</TableCell>
                                                        <TableCell className={cn("text-right font-mono tabular-nums", Math.abs(tx.balance) < 0.01 && "text-muted-foreground")}>{formatCurrency(tx.balance)}</TableCell>
                                                    </TableRow>
                                                ))}
                                                {cat.transactions.length === 0 && (
                                                    <TableRow>
                                                        <TableCell colSpan={5} className="text-center py-3 text-muted-foreground italic">
                                                            No transactions recorded in this category.
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                            </TableBody>
                                            <TableFooter>
                                                <TableRow className="bg-muted/40">
                                                    <TableCell colSpan={2} className="font-bold">Total</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(cat.totalCredit)}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(cat.totalDebit)}</TableCell>
                                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold", isZeroBal && "text-muted-foreground")}>{formatCurrency(cat.balance)}</TableCell>
                                                </TableRow>
                                            </TableFooter>
                                        </Table>
                                    </div>
                                );
                            };

                            if (!group.hasChildren) {
                                const isZeroBal = Math.abs(group.balance) < 0.01;
                                return (
                                    <AccordionItem key={idx} value={`post-${idx}`}>
                                        <AccordionTrigger className="hover:no-underline py-3">
                                            <div className="flex justify-between w-full pr-4 text-sm font-medium">
                                                <span className={cn(isZeroBal && "text-muted-foreground")}>{group.name}</span>
                                                <span className={cn(
                                                    "font-bold font-mono tabular-nums",
                                                    isZeroBal ? "text-muted-foreground font-normal" : group.balance > 0 ? "text-green-600" : "text-red-600"
                                                )}>
                                                    {formatCurrency(group.balance)}
                                                </span>
                                            </div>
                                        </AccordionTrigger>
                                        <AccordionContent>
                                            {renderPassbookTable(group)}
                                        </AccordionContent>
                                    </AccordionItem>
                                );
                            }

                            const isGroupZero = Math.abs(group.groupBalance) < 0.01;
                            const isDirectZero = Math.abs(group.balance) < 0.01;

                            return (
                                <AccordionItem key={idx} value={`post-${idx}`}>
                                    <AccordionTrigger className="hover:no-underline py-3">
                                        <div className="flex justify-between items-center w-full pr-4 text-sm font-medium">
                                            <div className="flex items-center gap-2">
                                                <span className={cn("font-semibold", isGroupZero && "text-muted-foreground")}>{group.name}</span>
                                                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                                    {group.children.length} sub-{group.children.length === 1 ? "category" : "categories"}
                                                </span>
                                            </div>
                                            <span className={cn(
                                                "font-bold font-mono tabular-nums",
                                                isGroupZero ? "text-muted-foreground font-normal" : group.groupBalance > 0 ? "text-green-600" : "text-red-600"
                                            )}>
                                                {formatCurrency(group.groupBalance)}
                                            </span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent>
                                        <div className="pl-3 sm:pl-5 border-l-2 border-primary/20 space-y-1">
                                            <Accordion type="single" collapsible className="w-full">
                                                <AccordionItem value={`sub-direct-${idx}`}>
                                                    <AccordionTrigger className="hover:no-underline py-2.5 text-xs">
                                                        <div className="flex justify-between w-full pr-3 font-medium">
                                                            <span className={cn(isDirectZero && "text-muted-foreground")}>
                                                                ↳ {group.name} (Direct Entries)
                                                            </span>
                                                            <span className={cn(
                                                                "font-bold font-mono tabular-nums",
                                                                isDirectZero ? "text-muted-foreground font-normal" : group.balance > 0 ? "text-green-600" : "text-red-600"
                                                            )}>
                                                                {formatCurrency(group.balance)}
                                                            </span>
                                                        </div>
                                                    </AccordionTrigger>
                                                    <AccordionContent>
                                                        {renderPassbookTable(group)}
                                                    </AccordionContent>
                                                </AccordionItem>

                                                {group.children.map((child, cIdx) => {
                                                    const isChildZero = Math.abs(child.balance) < 0.01;
                                                    return (
                                                        <AccordionItem key={`sub-${idx}-${cIdx}`} value={`sub-${idx}-${cIdx}`}>
                                                            <AccordionTrigger className="hover:no-underline py-2.5 text-xs">
                                                                <div className="flex justify-between w-full pr-3 font-medium">
                                                                    <span className={cn(isChildZero && "text-muted-foreground")}>
                                                                        ↳ {child.name}
                                                                    </span>
                                                                    <span className={cn(
                                                                        "font-bold font-mono tabular-nums",
                                                                        isChildZero ? "text-muted-foreground font-normal" : child.balance > 0 ? "text-green-600" : "text-red-600"
                                                                    )}>
                                                                        {formatCurrency(child.balance)}
                                                                    </span>
                                                                </div>
                                                            </AccordionTrigger>
                                                            <AccordionContent>
                                                                {renderPassbookTable(child)}
                                                            </AccordionContent>
                                                        </AccordionItem>
                                                    );
                                                })}
                                            </Accordion>
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            );
                        })}
                    </Accordion>
                </CardContent>

                {/* Dialog to Organize Main Categories & Sub-Categories */}
                <Dialog open={isGroupingDialogOpen} onOpenChange={setIsGroupingDialogOpen}>
                    <DialogContent className="sm:max-w-[520px] max-h-[85vh] overflow-y-auto">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 text-base">
                                <FolderTree className="h-4 w-4 text-primary" />
                                Organize Post Bank Main &amp; Sub-Categories
                            </DialogTitle>
                            <DialogDescription className="text-xs">
                                Assign sub-categories under any Main Category (for example, placing Jayaram Treatment, SLR Retirement - Jan 2026, Onam Celebration 2026, etc. under Staff Club Accounts).
                            </DialogDescription>
                        </DialogHeader>

                        <div className="space-y-2.5 py-2">
                            {s.postBankAccordionData.map(item => {
                                const currentSelection = draftParentMap[item.name] || "__MAIN__";
                                // Available Main Categories are those currently set to "__MAIN__" (excluding this item itself)
                                const availableParents = s.postBankAccordionData.filter(
                                    candidate =>
                                        candidate.name !== item.name &&
                                        (!draftParentMap[candidate.name] || draftParentMap[candidate.name] === "__MAIN__")
                                );
                                return (
                                    <div
                                        key={`group-row-${item.name}`}
                                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-md border p-2.5 bg-muted/15"
                                    >
                                        <div className="min-w-0">
                                            <div className="text-xs font-medium truncate">{item.name}</div>
                                            <div className="text-[11px] text-muted-foreground font-mono">
                                                Balance: {formatCurrency(item.balance)}
                                            </div>
                                        </div>
                                        <div className="w-full sm:w-[230px] shrink-0">
                                            <Select
                                                value={currentSelection}
                                                onValueChange={val =>
                                                    setDraftParentMap(prev => ({
                                                        ...prev,
                                                        [item.name]: val,
                                                    }))
                                                }
                                            >
                                                <SelectTrigger className="h-8 text-xs">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="__MAIN__" className="text-xs font-semibold">
                                                        Main Category (Top-Level)
                                                    </SelectItem>
                                                    {availableParents.map(parent => (
                                                        <SelectItem
                                                            key={`parent-opt-${item.name}-${parent.name}`}
                                                            value={parent.name}
                                                            className="text-xs"
                                                        >
                                                            ↳ Under {parent.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <DialogFooter className="gap-2 sm:gap-0">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setIsGroupingDialogOpen(false)}
                                disabled={isSavingGrouping}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                onClick={handleSaveGrouping}
                                disabled={isSavingGrouping}
                            >
                                {isSavingGrouping ? "Saving..." : "Save Grouping"}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>

                <Dialog open={isSubFundDialogOpen} onOpenChange={setIsSubFundDialogOpen}>
                    <DialogContent className="sm:max-w-[440px]">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2 text-base">
                                <ArrowRightLeft className="h-4 w-4 text-primary" />
                                Move / Settle Post Bank Sub-Fund Balance
                            </DialogTitle>
                            <DialogDescription className="text-xs">
                                Reallocate balance between Post Bank sub-funds (e.g., cover a deficit from Staff Club Accounts or move a remaining balance into Staff Club Accounts) without changing the overall Post Bank balance ({formatCurrency(s.closingBalance)}).
                            </DialogDescription>
                        </DialogHeader>

                        <div className="space-y-3 py-2">
                            <div className="space-y-1.5">
                                <Label className="text-xs">From Sub-Fund (Debit)</Label>
                                <Select value={moveFromSubFund} onValueChange={setMoveFromSubFund}>
                                    <SelectTrigger className="h-9 text-xs">
                                        <SelectValue placeholder="Select source sub-fund" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {s.postBankAccordionData.map(c => (
                                            <SelectItem key={`from-${c.name}`} value={c.name} className="text-xs">
                                                {c.parentCategory ? `↳ ${c.name} (${c.parentCategory})` : c.name} ({formatCurrency(c.balance)})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-xs">To Sub-Fund (Credit)</Label>
                                <Select value={moveToSubFund} onValueChange={setMoveToSubFund}>
                                    <SelectTrigger className="h-9 text-xs">
                                        <SelectValue placeholder="Select destination sub-fund" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {s.postBankAccordionData.map(c => (
                                            <SelectItem key={`to-${c.name}`} value={c.name} className="text-xs">
                                                {c.parentCategory ? `↳ ${c.name} (${c.parentCategory})` : c.name} ({formatCurrency(c.balance)})
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Amount (₹)</Label>
                                    <Input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        placeholder="0.00"
                                        className="h-9 text-xs font-mono"
                                        value={moveAmount}
                                        onChange={e => setMoveAmount(e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <Label className="text-xs">Date</Label>
                                    <Input
                                        type="date"
                                        className="h-9 text-xs"
                                        value={moveDate}
                                        onChange={e => setMoveDate(e.target.value)}
                                    />
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <Label className="text-xs">Description / Note</Label>
                                <Input
                                    type="text"
                                    placeholder={
                                        moveFromSubFund && moveToSubFund
                                            ? `Moved from ${moveFromSubFund} to ${moveToSubFund}`
                                            : "Internal sub-fund balance settlement"
                                    }
                                    className="h-9 text-xs"
                                    value={moveDescription}
                                    onChange={e => setMoveDescription(e.target.value)}
                                />
                            </div>

                            {moveFromSubFund && moveToSubFund && Number(moveAmount) > 0 && (() => {
                                const fromObj = s.postBankAccordionData.find(c => c.name === moveFromSubFund);
                                const toObj = s.postBankAccordionData.find(c => c.name === moveToSubFund);
                                const amt = Number(moveAmount) || 0;
                                const nextFromBal = (fromObj?.balance || 0) - amt;
                                const nextToBal = (toObj?.balance || 0) + amt;
                                return (
                                    <div className="rounded-md border bg-muted/30 p-2.5 text-xs space-y-1">
                                        <div className="font-medium text-muted-foreground mb-1">Balance Preview After Move:</div>
                                        <div className="flex justify-between">
                                            <span>{moveFromSubFund}:</span>
                                            <span className="font-mono tabular-nums">
                                                {formatCurrency(fromObj?.balance || 0)} →{" "}
                                                <strong className={cn(Math.abs(nextFromBal) < 0.01 ? "text-muted-foreground" : nextFromBal < 0 ? "text-red-600" : "text-green-600")}>
                                                    {formatCurrency(nextFromBal)}
                                                </strong>
                                            </span>
                                        </div>
                                        <div className="flex justify-between">
                                            <span>{moveToSubFund}:</span>
                                            <span className="font-mono tabular-nums">
                                                {formatCurrency(toObj?.balance || 0)} →{" "}
                                                <strong className={cn(Math.abs(nextToBal) < 0.01 ? "text-muted-foreground" : nextToBal < 0 ? "text-red-600" : "text-green-600")}>
                                                    {formatCurrency(nextToBal)}
                                                </strong>
                                            </span>
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>

                        <DialogFooter className="gap-2 sm:gap-0">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setIsSubFundDialogOpen(false)}
                                disabled={isSavingSubFundMove}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                onClick={handleSaveSubFundMove}
                                disabled={isSavingSubFundMove}
                            >
                                {isSavingSubFundMove ? "Moving..." : "Confirm Move"}
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </Card>
        )}

        <Card className="border bg-card">
            <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Loan Details (All Time)</CardTitle></CardHeader>
            <CardContent className="space-y-8 pt-4">
                <div>
                    <h3 className="text-sm font-semibold mb-3 text-red-600 border-b pb-2">Loan Taken</h3>
                    <div className="mb-4 rounded-lg border bg-muted/30 px-3 py-2">
                        <Table>
                            <TableFooter>
                                <TableRow className="bg-transparent border-0 hover:bg-transparent text-xs">
                                    <TableCell className="font-semibold p-1">Section Total (Loan Taken)</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold p-1">{formatCurrency(loanTakenTotal.totalLoan)}</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold p-1">{formatCurrency(loanTakenTotal.totalRepayment)}</TableCell>
                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold p-1", loanTakenTotal.balance < 0 ? "text-green-600" : "text-red-600")}>{formatCurrency(loanTakenTotal.balance)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </div>
                    <Accordion type="single" collapsible className="w-full">
                        {loanTakenDetails.map(loan => loan && (
                            <AccordionItem key={loan.id} value={loan.id}>
                                <AccordionTrigger className="py-2.5 hover:no-underline">
                                    <div className="flex justify-between w-full pr-4 text-sm font-medium">
                                      <span>{loan.personName}</span>
                                      <span className="font-mono tabular-nums font-semibold text-foreground">{formatCurrency(loan.balance)}</span>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                    <Table className="text-xs">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead className="text-right">Loan</TableHead>
                                                <TableHead className="text-right">Repayment</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {(loan.transactions || []).map(tx => tx && (
                                                <TableRow key={tx.id}>
                                                    <TableCell className="tabular-nums">{tx.date ? format(parseISO(tx.date), 'dd/MM/yy') : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-red-600">{tx.type === 'loan' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-green-600">{tx.type === 'repayment' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(tx.currentBalance)}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow className="bg-muted/40">
                                                <TableCell className="font-bold">Total</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(loan.totalGiven)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(loan.totalRepayment)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums font-bold">{formatCurrency(loan.balance)}</TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                        {loanTakenDetails.length === 0 && <div className="text-center py-4 text-muted-foreground text-xs italic">No loans taken recorded.</div>}
                    </Accordion>
                </div>

                <div>
                    <h3 className="text-sm font-semibold mb-3 text-green-600 border-b pb-2">Loan Given</h3>
                    <div className="mb-4 rounded-lg border bg-muted/30 px-3 py-2">
                        <Table>
                            <TableFooter>
                                <TableRow className="bg-transparent border-0 hover:bg-transparent text-xs">
                                    <TableCell className="font-semibold p-1">Section Total (Loan Given)</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold p-1">{formatCurrency(loanGivenTotal.totalLoan)}</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold p-1">{formatCurrency(loanGivenTotal.totalRepayment)}</TableCell>
                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold p-1", loanGivenTotal.balance < 0 ? "text-green-600" : "text-red-600")}>{formatCurrency(loanGivenTotal.balance)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </div>
                    <Accordion type="single" collapsible className="w-full">
                        {loanGivenDetails.map(loan => loan && (
                            <AccordionItem key={loan.id} value={loan.id}>
                                <AccordionTrigger className="py-2.5 hover:no-underline">
                                    <div className="flex justify-between w-full pr-4 text-sm font-medium">
                                      <span>{loan.personName}</span>
                                      <span className="font-mono tabular-nums font-semibold text-foreground">{formatCurrency(loan.balance)}</span>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                    <Table className="text-xs">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead className="text-right">Loan</TableHead>
                                                <TableHead className="text-right">Repayment</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {(loan.transactions || []).map(tx => tx && (
                                                <TableRow key={tx.id}>
                                                    <TableCell className="tabular-nums">{tx.date ? format(parseISO(tx.date), 'dd/MM/yy') : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-red-600">{tx.type === 'loan' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-green-600">{tx.type === 'repayment' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(tx.currentBalance)}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow className="bg-muted/40">
                                                <TableCell className="font-bold">Total</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(loan.totalGiven)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(loan.totalRepayment)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums font-bold">{formatCurrency(loan.balance)}</TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                        {loanGivenDetails.length === 0 && <div className="text-center py-4 text-muted-foreground text-xs italic">No loans given recorded.</div>}
                    </Accordion>
                </div>
            </CardContent>
        </Card>
      </div>
    );
  }

  const grandTotalInflow = monthlyReport.totalIncome + monthlyLoanReport.totalLoanTaken + monthlyLoanReport.totalRepaymentReceived + monthlyLoanReport.totalSBILoan + monthlyLoanReport.totalSBICharges + monthlyLoanReport.totalSBICashback + monthlyTransferSummary.totalIn;
  const sbiOut = monthlyLoanReport.totalSBIRepayment;
  const grandTotalOutflow = monthlyReport.totalExpense + monthlyLoanReport.totalLoanGiven + monthlyLoanReport.totalRepaymentMade + sbiOut + monthlyTransferSummary.total + monthlyLoanReport.totalSBICashback;
  const netBalance = grandTotalInflow - grandTotalOutflow;

  // Primary Ecosystem Opening Balance (before start of month) & Ledger Closing Balance (through end of month)
  const primaryReconciliation = useMemo(() => {
    if (!isPrimaryReport || !primaryAccount) return null;
    const isPrimaryCash = (id?: string) =>
      id === primaryAccount.id || id === "cash-wallet" || id === "digital-wallet";

    let openingBalance = 0;
    let ledgerMonthInflow = 0;
    let ledgerMonthOutflow = 0;

    transactions.forEach((t) => {
      if (!t || !t.date) return;
      const d = new Date(t.date);
      if (!isValid(d)) return;

      let inflow = 0;
      let outflow = 0;
      const amt = Number(t.amount) || 0;

      if (t.type === "income") {
        if (
          t.accountId === primaryAccount.id ||
          t.accountId === "cash-wallet" ||
          t.accountId === "digital-wallet" ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital"
        ) {
          inflow += amt;
        }
      } else if (t.type === "expense") {
        if (
          (t.paymentMethod === "online" && t.accountId === primaryAccount.id) ||
          t.paymentMethod === "cash" ||
          t.paymentMethod === "digital"
        ) {
          outflow += amt;
        }
      } else if (t.type === "transfer") {
        const fromCash = isPrimaryCash(t.fromAccountId);
        const toCash = isPrimaryCash(t.toAccountId);
        if (fromCash && !toCash) outflow += amt;
        if (toCash && !fromCash) inflow += amt;
      }

      if (isBefore(d, monthStart)) {
        openingBalance += inflow - outflow;
      } else if (isWithinInterval(d, { start: monthStart, end: monthEnd })) {
        ledgerMonthInflow += inflow;
        ledgerMonthOutflow += outflow;
      }
    });

    const ledgerClosingBalance =
      openingBalance + ledgerMonthInflow - ledgerMonthOutflow;
    const reportClosingBalance = openingBalance + netBalance;
    const variance = reportClosingBalance - ledgerClosingBalance;

    return {
      openingBalance,
      ledgerClosingBalance,
      reportClosingBalance,
      variance: Math.abs(variance) < 0.01 ? 0 : variance,
    };
  }, [isPrimaryReport, primaryAccount, transactions, monthStart, monthEnd, netBalance]);

  return (
    <div className="space-y-6">
        {primaryReconciliation && (
          <Card className="border bg-card">
            <CardHeader className="pb-3 border-b bg-muted/20 flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <div className="h-7 w-7 rounded-md bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                  <Landmark className="h-4 w-4" />
                </div>
                <span>
                  Primary ({primaryAccount?.name}) Monthly Statement Summary
                </span>
              </CardTitle>
              {Math.abs(primaryReconciliation.variance) < 0.01 ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600">
                  <ShieldCheck className="h-4 w-4" />
                  Reconciled with Ledger
                </span>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600">
                    <AlertTriangle className="h-4 w-4" />
                    Variance: {formatCurrency(primaryReconciliation.variance)}
                  </span>
                  {onOpenInspector && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs border-red-500/40 text-red-600 hover:bg-red-500/10"
                      onClick={onOpenInspector}
                    >
                      Inspect
                    </Button>
                  )}
                </div>
              )}
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Opening Balance
                  </p>
                  <p className="text-lg font-bold font-mono tabular-nums text-foreground">
                    {formatCurrency(primaryReconciliation.openingBalance)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Carried from prior month
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Monthly Net Flow
                  </p>
                  <p
                    className={cn(
                      "text-lg font-bold font-mono tabular-nums",
                      netBalance >= 0 ? "text-green-600" : "text-red-600"
                    )}
                  >
                    {netBalance >= 0 ? "+" : ""}
                    {formatCurrency(netBalance)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Inflow minus Outflow
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Closing Balance ({format(monthEnd, "dd/MM/yy")})
                  </p>
                  <p
                    className={cn(
                      "text-lg font-bold font-mono tabular-nums",
                      primaryReconciliation.reportClosingBalance >= 0
                        ? "text-primary"
                        : "text-red-600"
                    )}
                  >
                    {formatCurrency(primaryReconciliation.reportClosingBalance)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Opening + Monthly Net Flow
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Ledger Balance ({format(monthEnd, "dd/MM/yy")})
                  </p>
                  <p
                    className={cn(
                      "text-lg font-bold font-mono tabular-nums",
                      primaryReconciliation.ledgerClosingBalance >= 0
                        ? "text-foreground"
                        : "text-red-600"
                    )}
                  >
                    {formatCurrency(primaryReconciliation.ledgerClosingBalance)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Matches Transactions page
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <div className="grid gap-5 md:grid-cols-3">
            <Collapsible open={isInflowOpen} onOpenChange={setIsInflowOpen}>
              <CollapsibleTrigger asChild>
                <Card className="cursor-pointer border bg-card hover:bg-muted/30 transition-colors">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Total Inflow</CardTitle>
                    <div className="flex items-center gap-1.5">
                      <div className="h-7 w-7 rounded-md bg-emerald-500/10 text-green-600 flex items-center justify-center">
                        <TrendingUp className="h-4 w-4" />
                      </div>
                      {isInflowOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold font-mono tabular-nums text-green-600">{formatCurrency(grandTotalInflow)}</div>
                    <CollapsibleContent className="mt-4 pt-3 border-t space-y-2">
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Income:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyReport.totalIncome)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Loan Taken:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalLoanTaken)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Repay. Received:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalRepaymentReceived)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Transfer In:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyTransferSummary.totalIn)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">SBI Usage &amp; Charges:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalSBILoan + monthlyLoanReport.totalSBICharges)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">SBI Cashback:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalSBICashback)}</span></div>
                    </CollapsibleContent>
                  </CardContent>
                </Card>
              </CollapsibleTrigger>
            </Collapsible>

            <Collapsible open={isOutflowOpen} onOpenChange={setIsOutflowOpen}>
              <CollapsibleTrigger asChild>
                <Card className="cursor-pointer border bg-card hover:bg-muted/30 transition-colors">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Total Outflow</CardTitle>
                    <div className="flex items-center gap-1.5">
                      <div className="h-7 w-7 rounded-md bg-red-500/10 text-red-600 flex items-center justify-center">
                        <TrendingDown className="h-4 w-4" />
                      </div>
                      {isOutflowOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold font-mono tabular-nums text-red-600">{formatCurrency(grandTotalOutflow)}</div>
                    <CollapsibleContent className="mt-4 pt-3 border-t space-y-2">
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Expenses:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyReport.totalExpense)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Loan Given:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalLoanGiven)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Repay. Made:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalRepaymentMade)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">SBI Card Repay &amp; Cashback Adj:</span><span className="font-mono tabular-nums">{formatCurrency(sbiOut + monthlyLoanReport.totalSBICashback)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Transfer Out:</span><span className="font-mono tabular-nums">{formatCurrency(monthlyTransferSummary.total)}</span></div>
                    </CollapsibleContent>
                  </CardContent>
                </Card>
              </CollapsibleTrigger>
            </Collapsible>

            <Collapsible open={isNetOpen} onOpenChange={setIsNetOpen}>
              <CollapsibleTrigger asChild>
                <Card className="cursor-pointer border bg-card hover:bg-muted/30 transition-colors">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardTitle className="text-sm font-medium text-muted-foreground">Net Balance</CardTitle>
                    <div className="flex items-center gap-1.5">
                      <div className="h-7 w-7 rounded-md bg-primary/10 text-primary flex items-center justify-center">
                        <IndianRupee className="h-4 w-4" />
                      </div>
                      {isNetOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className={cn("text-2xl font-bold font-mono tabular-nums", netBalance >= 0 ? 'text-foreground' : 'text-red-600')}>{formatCurrency(netBalance)}</div>
                    <CollapsibleContent className="mt-4 pt-3 border-t space-y-2">
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Inflow:</span><span className="text-green-600 font-mono tabular-nums">{formatCurrency(grandTotalInflow)}</span></div>
                      <div className="flex justify-between text-xs"><span className="text-muted-foreground">Outflow:</span><span className="text-red-600 font-mono tabular-nums">{formatCurrency(grandTotalOutflow)}</span></div>
                    </CollapsibleContent>
                  </CardContent>
                </Card>
              </CollapsibleTrigger>
            </Collapsible>
        </div>

        <FinancialAdvice totalIncome={grandTotalInflow} totalExpense={grandTotalOutflow} expenseByCategory={Object.fromEntries(Object.entries(monthlyReport.expenseByCategory).map(([k,v]) => [k, v.total]))} />

        <div className="grid gap-6 lg:grid-cols-2 items-start">
            <div className="space-y-6">
                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Income Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table>
                            <TableHeader><TableRow><TableHead>Source</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {Object.entries(monthlyReport.incomeByCategory).map(([cat, { total }]) => (
                                    <TableRow key={cat}><TableCell className="font-medium">{cat}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(total)}</TableCell></TableRow>
                                ))}
                                <TableRow className="font-medium text-green-600">
                                    <TableCell>Repayment Received</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalRepaymentReceived)}</TableCell>
                                </TableRow>
                                <TableRow className="font-medium text-green-600">
                                    <TableCell>Transfer Credit</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums">
                                        {formatCurrency(monthlyTransferSummary.totalIn)}
                                        <span className="text-[11px] block font-sans font-normal text-muted-foreground text-right">Loan credit is not considered</span>
                                    </TableCell>
                                </TableRow>
                                {monthlyLoanReport.totalLoanTaken > 0 && (<TableRow className="font-medium text-green-600"><TableCell>Loan Taken</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalLoanTaken)}</TableCell></TableRow>)}
                                {monthlyLoanReport.totalSBILoan > 0 && (<TableRow className="font-medium text-green-600"><TableCell>SBI Credit Card Usage</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalSBILoan)}</TableCell></TableRow>)}
                                {monthlyLoanReport.totalSBICharges > 0 && (<TableRow className="font-medium text-green-600"><TableCell>SBI Credit Card Charges (Card Liability)</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalSBICharges)}</TableCell></TableRow>)}
                                {monthlyLoanReport.totalSBICashback > 0 && (<TableRow className="font-medium text-green-600"><TableCell>SBI Credit Card Cashback</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalSBICashback)}</TableCell></TableRow>)}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Inflow</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(grandTotalInflow)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Detailed Income Breakdown</CardTitle><CardDescription className="text-xs">Itemized sources for each income category.</CardDescription></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableBody>
                                {Object.entries(monthlyReport.incomeByCategory).map(([catName, data]) => (
                                    <React.Fragment key={catName}>
                                        <TableRow className="bg-muted/60 hover:bg-muted/60"><TableCell className="font-bold text-primary">{catName}</TableCell><TableCell className="text-right font-mono tabular-nums font-bold text-green-600">{formatCurrency(data.total)}</TableCell></TableRow>
                                        {Object.entries(data.subcategories).sort(([,a],[,b]) => b - a).map(([sub, amt]) => (
                                            <TableRow key={sub} className="border-0"><TableCell className="pl-6">{sub}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(amt)}</TableCell></TableRow>
                                        ))}
                                    </React.Fragment>
                                ))}
                                {Object.keys(monthlyReport.incomeByCategory).length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No regular income categories.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Grand Total Income</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums font-bold text-green-600">{formatCurrency(monthlyReport.totalIncome)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">SBI Credit Card Usage Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.sbiLoanTransactions.map((tx, idx) => (<TableRow key={idx}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.sbiLoanTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No usage recorded.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Usage</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(monthlyLoanReport.totalSBILoan)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">SBI Credit Card Cashback Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.sbiCashbackTransactions.map((tx, idx) => (<TableRow key={idx}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.sbiCashbackTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No cashback recorded.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Cashback</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(monthlyLoanReport.totalSBICashback)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Loan Taken Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>From</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.loanTakenTransactions.map(tx => (<TableRow key={tx.name}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.loanTakenTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No loans taken.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Taken</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(monthlyLoanReport.totalLoanTaken)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Repayment Received Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>From Person</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.repaymentReceivedTransactions.map(tx => (<TableRow key={tx.name}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.repaymentReceivedTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No repayments received.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Received</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(monthlyLoanReport.totalRepaymentReceived)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20">
                        <CardTitle className="text-base font-semibold">Transfer Credit Details</CardTitle>
                        <CardDescription className="text-xs">Itemized inflows from external accounts into the Primary Ecosystem.</CardDescription>
                    </CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Source Account</TableHead>
                                    <TableHead className="text-right">Amount</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {monthlyTransferSummary.detailsIn.map(tx => (
                                    <TableRow key={tx.name}>
                                        <TableCell>{tx.name}</TableCell>
                                        <TableCell className="text-right font-mono tabular-nums text-green-600">{formatCurrency(tx.amount)}</TableCell>
                                    </TableRow>
                                ))}
                                {monthlyTransferSummary.detailsIn.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No external transfer credits.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Transfer In</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(monthlyTransferSummary.totalIn)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>
            </div>

            <div className="space-y-6">
                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Expense Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table>
                            <TableHeader><TableRow><TableHead>Outflow Type</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                <TableRow><TableCell>Regular Expenses</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(monthlyReport.totalRegularExpense)}</TableCell></TableRow>
                                <TableRow><TableCell>Occasional Expenses</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(monthlyReport.totalOccasionalExpense)}</TableCell></TableRow>
                                {monthlyLoanReport.totalLoanGiven > 0 && (<TableRow className="font-medium text-red-600"><TableCell>Loan Given</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalLoanGiven)}</TableCell></TableRow>)}
                                {monthlyLoanReport.totalRepaymentMade > 0 && (<TableRow className="font-medium text-red-600"><TableCell>Repayment Made</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyLoanReport.totalRepaymentMade)}</TableCell></TableRow>)}
                                {(sbiOut + monthlyLoanReport.totalSBICashback > 0) && (<TableRow className="font-medium text-red-600"><TableCell>SBI Credit Card Repayment</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(sbiOut + monthlyLoanReport.totalSBICashback)}</TableCell></TableRow>)}
                                {monthlyTransferSummary.total > 0 && (<TableRow className="font-medium text-red-600"><TableCell>Transfer Out</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(monthlyTransferSummary.total)}</TableCell></TableRow>)}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Outflow</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(grandTotalOutflow)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Detailed Regular Expenses</CardTitle><CardDescription className="text-xs">Breakdown by category and sub-category.</CardDescription></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableBody>
                                {Object.entries(monthlyReport.regularExpenseByCategory).sort(([,a],[,b]) => b.total - a.total).map(([catName, data]) => (
                                    <React.Fragment key={catName}>
                                        <TableRow className="bg-muted/60 hover:bg-muted/60"><TableCell className="font-bold text-red-600">{catName}</TableCell><TableCell className="text-right font-mono tabular-nums font-bold text-red-600">{formatCurrency(data.total)}</TableCell></TableRow>
                                        {Object.entries(data.subcategories).sort(([,a],[,b]) => b - a).map(([sub, amt]) => (
                                            <TableRow key={sub} className="border-0"><TableCell className="pl-6">{sub}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(amt)}</TableCell></TableRow>
                                        ))}
                                    </React.Fragment>
                                ))}
                                {Object.keys(monthlyReport.regularExpenseByCategory).length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No regular expenses recorded.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Regular Expenses</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums font-bold text-red-600">{formatCurrency(monthlyReport.totalRegularExpense)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Detailed Occasional Expenses</CardTitle><CardDescription className="text-xs">Non-recurring or special-month items.</CardDescription></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableBody>
                                {Object.entries(monthlyReport.occasionalExpenseByCategory).sort(([,a],[,b]) => b.total - a.total).map(([catName, data]) => (
                                    <React.Fragment key={catName}>
                                        <TableRow className="bg-muted/60 hover:bg-muted/60"><TableCell className="font-bold text-red-600">{catName}</TableCell><TableCell className="text-right font-mono tabular-nums font-bold text-red-600">{formatCurrency(data.total)}</TableCell></TableRow>
                                        {Object.entries(data.subcategories).sort(([,a],[,b]) => b - a).map(([sub, amt]) => (
                                            <TableRow key={sub} className="border-0"><TableCell className="pl-6">{sub}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(amt)}</TableCell></TableRow>
                                        ))}
                                    </React.Fragment>
                                ))}
                                {Object.keys(monthlyReport.occasionalExpenseByCategory).length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No occasional expenses.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Occasional Expenses</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums font-bold text-red-600">{formatCurrency(monthlyReport.totalOccasionalExpense)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">SBI Credit Card Repayment</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.sbiRepaymentTransactions.map((tx, idx) => (<TableRow key={`rep-${idx}`}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.sbiChargesTransactions.map((tx, idx) => (<TableRow key={`chg-${idx}`}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.sbiCashbackTransactions.map((tx, idx) => (<TableRow key={`cb-out-${idx}`}><TableCell>{tx.name} (Cashback)</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {(monthlyLoanReport.sbiRepaymentTransactions.length === 0 && monthlyLoanReport.sbiChargesTransactions.length === 0 && monthlyLoanReport.sbiCashbackTransactions.length === 0) && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No repayment activities recorded.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Repayment & Adj.</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(sbiOut + monthlyLoanReport.totalSBICashback)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Loan Given Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>To Person</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.loanGivenTransactions.map(tx => (<TableRow key={tx.name}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.loanGivenTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No loans given.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Given</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(monthlyLoanReport.totalLoanGiven)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">Repayment Made Details</CardTitle></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader><TableRow><TableHead>To Person</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                            <TableBody>
                                {monthlyLoanReport.repaymentMadeTransactions.map(tx => (<TableRow key={tx.name}><TableCell>{tx.name}</TableCell><TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(tx.amount)}</TableCell></TableRow>))}
                                {monthlyLoanReport.repaymentMadeTransactions.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No repayments made.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Made</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(monthlyLoanReport.totalRepaymentMade)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>

                <Card className="border bg-card">
                    <CardHeader className="pb-3 border-b bg-muted/20"><CardTitle className="text-base font-semibold">External Transfer Details</CardTitle><CardDescription className="text-xs">Outflows from the Primary Ecosystem to external bank accounts.</CardDescription></CardHeader>
                    <CardContent className="pt-3">
                        <Table className="text-xs">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Target Account</TableHead>
                                    <TableHead className="text-right">Amount</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {monthlyTransferSummary.details.map((t, idx) => (
                                    <TableRow key={idx}>
                                        <TableCell>{t.name}</TableCell>
                                        <TableCell className="text-right font-mono tabular-nums text-red-600">{formatCurrency(t.amount)}</TableCell>
                                    </TableRow>
                                ))}
                                {monthlyTransferSummary.details.length === 0 && <TableRow><TableCell colSpan={2} className="text-center py-4 text-muted-foreground italic">No external transfers.</TableCell></TableRow>}
                            </TableBody>
                            <TableFooter>
                                <TableRow className="bg-muted/40">
                                    <TableCell className="font-bold">Total Transfer Out</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(monthlyTransferSummary.total)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </CardContent>
                </Card>
            </div>
        </div>

        <Card className="border bg-card">
            <CardHeader className="pb-3 border-b bg-muted/20">
                <CardTitle className="text-base font-semibold">Loan Details (All Time)</CardTitle>
                <CardDescription className="text-xs">Comprehensive history of all loans linked to your Primary Ecosystem.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-8 pt-4">
                <div>
                    <h3 className="text-sm font-semibold mb-3 text-red-600 border-b pb-2">Loan Taken</h3>
                    <div className="mb-4 rounded-lg border bg-muted/30 px-3 py-2">
                        <Table>
                            <TableFooter>
                                <TableRow className="bg-transparent border-0 hover:bg-transparent text-xs">
                                    <TableCell className="font-semibold p-1">Section Total (Loan Taken)</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold p-1">{formatCurrency(loanTakenTotal.totalLoan)}</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold p-1">{formatCurrency(loanTakenTotal.totalRepayment)}</TableCell>
                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold p-1", loanTakenTotal.balance < 0 ? "text-green-600" : "text-red-600")}>{formatCurrency(loanTakenTotal.balance)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </div>
                    <Accordion type="single" collapsible className="w-full">
                        {loanTakenDetails.map(loan => loan && (
                            <AccordionItem key={loan.id} value={loan.id}>
                                <AccordionTrigger className="py-2.5 hover:no-underline">
                                    <div className="flex justify-between w-full pr-4 text-sm font-medium">
                                        <span>{loan.personName}</span>
                                        <span className="font-mono tabular-nums font-semibold text-foreground">{formatCurrency(loan.balance)}</span>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                    <Table className="text-xs">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead className="text-right">Loan</TableHead>
                                                <TableHead className="text-right">Repayment</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {(loan.transactions || []).map(tx => tx && (
                                                <TableRow key={tx.id}>
                                                    <TableCell className="tabular-nums">{tx.date ? format(parseISO(tx.date), 'dd/MM/yy') : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-red-600">{tx.type === 'loan' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-green-600">{tx.type === 'repayment' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(tx.currentBalance)}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow className="bg-muted/40">
                                                <TableCell className="font-bold">Total</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(loan.totalGiven)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(loan.totalRepayment)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums font-bold">{formatCurrency(loan.balance)}</TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                        {loanTakenDetails.length === 0 && <div className="text-center py-4 text-muted-foreground text-xs italic">No loans taken recorded.</div>}
                    </Accordion>
                </div>

                <div>
                    <h3 className="text-sm font-semibold mb-3 text-green-600 border-b pb-2">Loan Given</h3>
                    <div className="mb-4 rounded-lg border bg-muted/30 px-3 py-2">
                        <Table>
                            <TableFooter>
                                <TableRow className="bg-transparent border-0 hover:bg-transparent text-xs">
                                    <TableCell className="font-semibold p-1">Section Total (Loan Given)</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold p-1">{formatCurrency(loanGivenTotal.totalLoan)}</TableCell>
                                    <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold p-1">{formatCurrency(loanGivenTotal.totalRepayment)}</TableCell>
                                    <TableCell className={cn("text-right font-mono tabular-nums font-bold p-1", loanGivenTotal.balance < 0 ? "text-green-600" : "text-red-600")}>{formatCurrency(loanGivenTotal.balance)}</TableCell>
                                </TableRow>
                            </TableFooter>
                        </Table>
                    </div>
                    <Accordion type="single" collapsible className="w-full">
                        {loanGivenDetails.map(loan => loan && (
                            <AccordionItem key={loan.id} value={loan.id}>
                                <AccordionTrigger className="py-2.5 hover:no-underline">
                                    <div className="flex justify-between w-full pr-4 text-sm font-medium">
                                        <span>{loan.personName}</span>
                                        <span className="font-mono tabular-nums font-semibold text-foreground">{formatCurrency(loan.balance)}</span>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent>
                                    <Table className="text-xs">
                                        <TableHeader>
                                            <TableRow>
                                                <TableHead>Date</TableHead>
                                                <TableHead className="text-right">Loan</TableHead>
                                                <TableHead className="text-right">Repayment</TableHead>
                                                <TableHead className="text-right">Balance</TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {(loan.transactions || []).map(tx => tx && (
                                                <TableRow key={tx.id}>
                                                    <TableCell className="tabular-nums">{tx.date ? format(parseISO(tx.date), 'dd/MM/yy') : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-red-600">{tx.type === 'loan' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums text-green-600">{tx.type === 'repayment' ? formatCurrency(tx.amount) : ''}</TableCell>
                                                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(tx.currentBalance)}</TableCell>
                                                </TableRow>
                                            ))}
                                        </TableBody>
                                        <TableFooter>
                                            <TableRow className="bg-muted/40">
                                                <TableCell className="font-bold">Total</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-red-600 font-bold">{formatCurrency(loan.totalGiven)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums text-green-600 font-bold">{formatCurrency(loan.totalRepayment)}</TableCell>
                                                <TableCell className="text-right font-mono tabular-nums font-bold">{formatCurrency(loan.balance)}</TableCell>
                                            </TableRow>
                                        </TableFooter>
                                    </Table>
                                </AccordionContent>
                            </AccordionItem>
                        ))}
                        {loanGivenDetails.length === 0 && <div className="text-center py-4 text-muted-foreground text-xs italic">No loans given recorded.</div>}
                    </Accordion>
                </div>
            </CardContent>
        </Card>
    </div>
  );
}

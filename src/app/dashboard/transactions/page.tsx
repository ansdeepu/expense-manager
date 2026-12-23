
"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef, use } from "react";
import { TransactionTable } from "@/components/dashboard/transactions/transaction-table";
import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot, orderBy, doc, setDoc, updateDoc } from "firebase/firestore";
import type { Account, Transaction, Loan, Category } from "@/lib/data";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { format, isWithinInterval, startOfDay, endOfDay } from "date-fns";
import { CalendarIcon, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, Printer, Search, XCircle, PlusCircle, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useAuthState } from "@/hooks/use-auth-state";
import { Card, CardFooter, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AddTransactionDialog } from "@/components/dashboard/transactions/add-transaction-dialog";
import { AccountDetailsDialog } from "@/components/dashboard/account-details-dialog";
import { BalanceBreakdownDialog } from "@/components/dashboard/transactions/balance-breakdown-dialog";
import { AccountInspectorDialog } from "@/components/dashboard/account-inspector-dialog";

type WalletType = 'cash-wallet' | 'digital-wallet';
type AccountForDetails = (Account) | { id: WalletType, name: string, balance: number, walletPreferences?: any };

const formatCurrency = (amount: number) => {
  if (Object.is(amount, -0)) {
    amount = 0;
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(amount);
};

const textColors = [
  "text-sky-800 dark:text-sky-200",
  "text-amber-800 dark:text-amber-200",
  "text-emerald-800 dark:text-emerald-200",
  "text-rose-800 dark:text-rose-200",
  "text-violet-800 dark:text-violet-200",
  "text-cyan-800 dark:text-cyan-200",
  "text-fuchsia-800 dark:text-fuchsia-200",
  "text-orange-800 dark:text-orange-200",
];

const PaginationControls = ({ currentPage, totalPages, setCurrentPage }: { currentPage: number, totalPages: number, setCurrentPage: (page: number) => void }) => (
    <div className="flex items-center gap-2 print-hide">
      <Button
        variant="outline"
        className="h-8 w-8 p-0"
        onClick={() => setCurrentPage(1)}
        disabled={currentPage === 1}
      >
        <span className="sr-only">Go to first page</span>
        <ChevronsLeft className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        className="h-8 w-8 p-0"
        onClick={() => setCurrentPage(currentPage - 1)}
        disabled={currentPage === 1}
      >
        <span className="sr-only">Go to previous page</span>
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <div className="flex items-center justify-center text-sm font-medium px-2">
        Page {currentPage} of {totalPages}
      </div>
      <Button
        variant="outline"
        className="h-8 w-8 p-0"
        onClick={() => setCurrentPage(currentPage + 1)}
        disabled={currentPage === totalPages}
      >
        <span className="sr-only">Next page</span>
        <ChevronRight className="h-4 w-4" />
      </Button>
      <Button
        variant="outline"
        className="h-8 w-8 p-0"
        onClick={() => setCurrentPage(totalPages)}
        disabled={currentPage === totalPages}
      >
        <span className="sr-only">Go to last page</span>
        <ChevronsRight className="h-4 w-4" />
      </Button>
    </div>
);

export default function TransactionsPage(props: {
  params: Promise<any>;
  searchParams: Promise<any>;
}) {
  const params = use(props.params);
  const searchParams = use(props.searchParams);

  const [user, userLoading] = useAuthState();
  const [rawAccounts, setRawAccounts] = useState<Omit<Account, 'balance'>[]>([]);
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [walletPreferences, setWalletPreferences] = useState<{ cash?: { balance?: number, date?: string }, digital?: { balance?: number, date?: string } }>({});
  const [dataLoading, setDataLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [currentPage, setCurrentPage] = useState(1);
  const [reconciliationDate, setReconciliationDate] = useState<Date | undefined>();
  const itemsPerPage = 100;
  
  const [isDetailsDialogOpen, setIsDetailsDialogOpen] = useState(false);
  const [isBreakdownDialogOpen, setIsBreakdownDialogOpen] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isDetailsEcosystem, setIsDetailsEcosystem] = useState(false);
  const [selectedAccountForDetails, setSelectedAccountForDetails] = useState<AccountForDetails | null>(null);
  const [selectedBreakdown, setSelectedBreakdown] = useState<any>(null);

  const [isAddOrEditDialogOpen, setIsAddOrEditDialogOpen] = useState(false);
  const [transactionToEdit, setTransactionToEdit] = useState<Transaction | null>(null);

  const accountUpdateTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const walletUpdateTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const debouncedUpdateAccount = useCallback((accountId: string, data: { actualBalance?: number | null }) => {
        if (accountUpdateTimeoutRef.current) clearTimeout(accountUpdateTimeoutRef.current);
        accountUpdateTimeoutRef.current = setTimeout(async () => {
            if (!user) return;
            const accountRef = doc(db, "accounts", accountId);
            await updateDoc(accountRef, { ...data, actualBalanceDate: reconciliationDate?.toISOString() });
        }, 500);
    }, [user, reconciliationDate]);
    
  const debouncedUpdateWallet = useCallback((walletType: 'cash' | 'digital', data: { balance?: number | null }) => {
    if (walletUpdateTimeoutRef.current) clearTimeout(walletUpdateTimeoutRef.current);
    walletUpdateTimeoutRef.current = setTimeout(async () => {
        if (!user) return;
        const prefRef = doc(db, "user_preferences", user.uid);
        const updatedWallets = { 
            ...walletPreferences, 
            [walletType]: { ...walletPreferences[walletType], ...data, date: reconciliationDate?.toISOString() } 
        };
        await setDoc(prefRef, { wallets: updatedWallets }, { merge: true });
    }, 500);
  }, [user, walletPreferences, reconciliationDate]);
  
  const handleReconciliationDateChange = async (date: Date | undefined) => {
    setReconciliationDate(date);
    if (!user || !date) return;
    const prefRef = doc(db, "user_preferences", user.uid);
    await setDoc(prefRef, { reconciliationDate: date.toISOString() }, { merge: true });
  };

  useEffect(() => {
    if (user) {
      const accountsQuery = query(collection(db, "accounts"), where("userId", "==", user.uid));
      const unsubscribeAccounts = onSnapshot(accountsQuery, (snapshot) => {
        const userAccounts = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Omit<Account, 'balance'>));
        setRawAccounts(userAccounts);
        if (dataLoading) setDataLoading(false);
      });

      const transactionsQuery = query(collection(db, "transactions"), where("userId", "==", user.uid));
      const unsubscribeTransactions = onSnapshot(transactionsQuery, (snapshot) => {
        setAllTransactions(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Transaction)));
      });

      const categoriesQuery = query(collection(db, "categories"), where("userId", "==", user.uid));
      const unsubscribeCategories = onSnapshot(categoriesQuery, (snapshot) => {
        setCategories(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Category)));
      });
      
      const preferencesDocRef = doc(db, "user_preferences", user.uid);
      const unsubscribePreferences = onSnapshot(preferencesDocRef, (doc) => {
        if (doc.exists()) {
          const prefs = doc.data();
          setWalletPreferences(prefs.wallets || {});
          if (prefs.reconciliationDate) {
              setReconciliationDate(new Date(prefs.reconciliationDate));
          } else {
              setReconciliationDate(new Date());
          }
        } else {
             setReconciliationDate(new Date());
        }
      });
      
      const loansQuery = query(collection(db, "loans"), where("userId", "==", user.uid));
        const unsubscribeLoans = onSnapshot(loansQuery, (snapshot) => {
            const userLoans = snapshot.docs.map(doc => {
                const data = doc.data();
                const transactions = data.transactions || [];
                const totalLoan = transactions.filter((t: any) => t.type === 'loan').reduce((sum: number, t: any) => sum + t.amount, 0);
                const totalRepayment = transactions.filter((t: any) => t.type === 'repayment').reduce((sum: number, t: any) => sum + t.amount, 0);
                return {
                    id: doc.id,
                    ...data,
                    transactions,
                    totalLoan,
                    totalRepayment,
                    balance: totalLoan - totalRepayment,
                } as Loan;
            });
            setLoans(userLoans);
        });

      return () => {
        unsubscribeAccounts();
        unsubscribeTransactions();
        unsubscribeCategories();
        unsubscribePreferences();
        unsubscribeLoans();
      };
    } else if (!userLoading) {
      setDataLoading(false);
    }
  }, [user, userLoading, dataLoading]);

  const { accounts, cashWalletBalance, digitalWalletBalance } = useMemo(() => {
    let cashBalance = 0;
    let digitalBalance = 0;
    const accountBalances: { [key: string]: number } = {};
    const accountMap = new Map(rawAccounts.map(acc => [acc.id, acc]));

    rawAccounts.forEach(acc => {
        accountBalances[acc.id] = 0;
    });

    const chronologicalTransactions = [...allTransactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    
    chronologicalTransactions.forEach(t => {
      if (t.type === 'income' && t.accountId && accountBalances[t.accountId] !== undefined) {
          const account = accountMap.get(t.accountId);
          if (account?.type !== 'card') {
            accountBalances[t.accountId] += t.amount;
          }
      } else if (t.type === 'expense') {
        if (t.paymentMethod === 'online' && t.accountId && accountBalances[t.accountId] !== undefined) {
            const account = accountMap.get(t.accountId);
            if (account?.type === 'card') {
              accountBalances[t.accountId] += t.amount; 
            } else {
              accountBalances[t.accountId] -= t.amount;
            }
        } else if (t.paymentMethod === 'cash') {
          cashBalance -= t.amount;
        } else if (t.paymentMethod === 'digital') {
          digitalBalance -= t.amount;
        }
      } else if (t.type === 'transfer') {
        if (t.fromAccountId && accountBalances[t.fromAccountId] !== undefined) {
          const fromAccount = accountMap.get(t.fromAccountId);
          if (fromAccount?.type === 'card') {
            accountBalances[t.fromAccountId] += t.amount;
          } else {
            accountBalances[t.fromAccountId] -= t.amount;
          }
        } else if (t.fromAccountId === 'cash-wallet') {
          cashBalance -= t.amount;
        } else if (t.fromAccountId === 'digital-wallet') {
          digitalBalance -= t.amount;
        }

        if (t.toAccountId && accountBalances[t.toAccountId] !== undefined) {
           const toAccount = accountMap.get(t.toAccountId);
           if (toAccount?.type === 'card') {
             accountBalances[t.toAccountId] -= t.amount;
           } else {
             accountBalances[t.toAccountId] += t.amount;
           }
        } else if (t.toAccountId === 'cash-wallet') {
          cashBalance += t.amount;
        } else if (t.toAccountId === 'digital-wallet') {
          digitalBalance += t.amount;
        }
      }
    });

    const finalAccounts = rawAccounts
      .map(acc => ({
          ...acc,
          balance: accountBalances[acc.id] ?? 0,
      }))
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    
    return { 
      accounts: finalAccounts, 
      cashWalletBalance: cashBalance,
      digitalWalletBalance: digitalBalance 
    };
  }, [rawAccounts, allTransactions]);

  const primaryAccount = useMemo(() => accounts.find(a => a.isPrimary), [accounts]);
  
  useEffect(() => {
    if (!activeTab) {
      if (primaryAccount) {
        setActiveTab(primaryAccount.id);
      } else if (accounts.length > 0) {
        setActiveTab(accounts[0].id);
      }
    }
  }, [primaryAccount, accounts, activeTab]);
  
  const getAccountName = useCallback((accountId?: string, paymentMethod?: Transaction['paymentMethod']) => {
    if (accountId === 'cash-wallet' || paymentMethod === 'cash') return "Cash Wallet";
    if (accountId === 'digital-wallet' || paymentMethod === 'digital') return "Digital Wallet";

    if (accountId?.startsWith('loan-virtual-account-')) {
        const personName = accountId.replace('loan-virtual-account-', '').replace(/-/g, ' ');
        const loan = loans.find(l => l.personName.toLowerCase() === personName.toLowerCase());
        if (loan) return loan.personName;
        return personName;
    }

    if (!accountId) return "-";
    
    const account = accounts.find((a) => a.id === accountId);
    if (!account) {
         const loan = loans.find(l => l.id === accountId);
         if (loan) return loan.personName;
         return "N/A";
    }
    
    return account.name;
  }, [accounts, loans]);

  const getLoanDisplayInfo = useMemo(() => {
    return (t: Transaction) => {
        const defaultInfo = { isLoan: false, type: t.type, category: t.category, description: t.description, descriptionClassName: "" };

        if (t.type === 'transfer') {
            if (t.loanTransactionId) {
                const loan = loans.find(l => l.transactions.some(lt => lt.id === t.loanTransactionId));
                if (loan) {
                    const loanTx = loan.transactions.find(lt => lt.id === t.loanTransactionId);
                    if (loanTx) {
                        const otherPartyName = loan.personName;
                        const isLoanTaken = loan.type === 'taken';
                        const isRepayment = loanTx.type === 'repayment';
                        let descriptionPrefix = '';

                        if (isLoanTaken) {
                            descriptionPrefix = isRepayment ? 'Repayment to' : 'Loan from';
                        } else { 
                            descriptionPrefix = isRepayment ? 'Repayment from' : 'Loan to';
                        }
                        
                        const description = `${descriptionPrefix} ${otherPartyName}`;
                        return { isLoan: true, type: loanTx.type, category: 'Loan', description, descriptionClassName: 'text-orange-600 font-bold' };
                    }
                }
            }

            const fromIsPrimaryBank = rawAccounts.find(a => a.isPrimary)?.id === t.fromAccountId;
            const toIsPrimaryBank = rawAccounts.find(a => a.isPrimary)?.id === t.toAccountId;
            const fromIsWallet = t.fromAccountId === 'cash-wallet' || t.fromAccountId === 'digital-wallet';
            const toIsWallet = t.toAccountId === 'cash-wallet' || t.toAccountId === 'digital-wallet';

            if (fromIsPrimaryBank && toIsWallet) {
                const toWalletName = t.toAccountId === 'cash-wallet' ? 'Cash' : 'Digital';
                return { ...defaultInfo, type: 'issue' as const, description: `Issue to ${toWalletName} Wallet` };
            }

            if (fromIsWallet && toIsPrimaryBank) {
                const fromWalletName = t.fromAccountId === 'cash-wallet' ? 'Cash' : 'Digital';
                return { ...defaultInfo, type: 'return' as const, description: `Return from ${fromWalletName} Wallet` };
            }
        }
        
        return defaultInfo;
    };
  }, [loans, rawAccounts]);

  const getTransactionSortOrder = useCallback((t: Transaction) => {
    const loanInfo = getLoanDisplayInfo(t);
    if (loanInfo.type === 'return') return 1;
    if (loanInfo.type === 'transfer' && !loanInfo.isLoan) return 2;

    if (loanInfo.isLoan) {
        const loan = loans.find(l => l.transactions.some(lt => lt.id === t.loanTransactionId));
        if(loan) {
            if (loanInfo.type === 'repayment' && loan.type === 'taken') return 3;
            if (loanInfo.type === 'loan' && loan.type === 'given') return 4;
            if (loanInfo.type === 'repayment' && loan.type === 'given') return 7;
            if (loanInfo.type === 'loan' && loan.type === 'taken') return 8;
        }
    }
    if (loanInfo.type === 'expense') return 5;
    if (loanInfo.type === 'issue') return 6;
    if (loanInfo.type === 'income') return 9;
    return 99;
  }, [getLoanDisplayInfo, loans]);

 const { filteredTransactions, transactionBalanceMap, transactionBreakdownMap, searchMatchedTotal } = useMemo(() => {
    if (!activeTab) return { filteredTransactions: [], transactionBalanceMap: new Map(), transactionBreakdownMap: new Map(), searchMatchedTotal: 0 };

    const isPrimaryView = activeTab === primaryAccount?.id;
    const creditCardIds = accounts.filter(acc => acc.type === 'card').map(acc => acc.id);
    
    const viewTransactions = allTransactions.filter(t => {
        if (t.isSubFundTransfer) return false;
        const fromAccountIsWallet = t.fromAccountId === 'cash-wallet' || t.fromAccountId === 'digital-wallet';
        const toAccountIsWallet = t.toAccountId === 'cash-wallet' || t.toAccountId === 'digital-wallet';
        
        let fromCurrentView: boolean;
        let toCurrentView: boolean;
        let accountIsInView = false;
        
        if (isPrimaryView) {
            fromCurrentView = t.fromAccountId === activeTab || fromAccountIsWallet || (t.fromAccountId ? creditCardIds.includes(t.fromAccountId) : false);
            toCurrentView = t.toAccountId === activeTab || toAccountIsWallet || (t.toAccountId ? creditCardIds.includes(t.toAccountId) : false);
            if (t.type === 'expense' || t.type === 'income') {
                accountIsInView = t.accountId === activeTab || t.paymentMethod === 'cash' || t.paymentMethod === 'digital' || (t.accountId ? creditCardIds.includes(t.accountId) : false);
            }
        } else {
            fromCurrentView = t.fromAccountId === activeTab;
            toCurrentView = t.toAccountId === activeTab;
            if (t.type === 'expense' || t.type === 'income') {
              accountIsInView = t.accountId === activeTab;
            }
        }
        
        return fromCurrentView || toCurrentView || accountIsInView;
    });

    viewTransactions.sort((a, b) => {
      const dateA = new Date(a.date).getTime();
      const dateB = new Date(b.date).getTime();
      if (dateA !== dateB) return dateB - dateA;
      const orderA = getTransactionSortOrder(a);
      const orderB = getTransactionSortOrder(b);
      if (orderA !== orderB) return orderA - orderB;
      return b.amount - a.amount;
    });

    const balances = new Map<string, number>();
    const breakdowns = new Map<string, any>();
    
    const activeAccountInfo = accounts.find(a => a.id === activeTab);

    let runningBank = accounts.find(a => a.id === primaryAccount?.id)?.balance ?? 0;
    let runningCash = cashWalletBalance;
    let runningDigital = digitalWalletBalance;
    const runningCards: Record<string, number> = {};
    accounts.filter(a => a.type === 'card').forEach(a => {
        runningCards[a.id] = a.balance;
    });

    let runningActiveBalance = 0;
    if (activeTab === 'cash-wallet') runningActiveBalance = cashWalletBalance;
    else if (activeTab === 'digital-wallet') runningActiveBalance = digitalWalletBalance;
    else if (activeAccountInfo) {
        runningActiveBalance = activeAccountInfo.type === 'card' ? runningCards[activeTab!] : activeAccountInfo.balance;
    }

    for (const t of viewTransactions) {
      if (isPrimaryView) {
          const currentEcosystemBalance = runningBank + runningCash + runningDigital;
          balances.set(t.id, currentEcosystemBalance);
          breakdowns.set(t.id, {
              bank: runningBank,
              cash: runningCash,
              digital: runningDigital,
              cards: { ...runningCards },
              total: currentEcosystemBalance
          });
      } else {
          balances.set(t.id, runningActiveBalance);
      }

      if (!isPrimaryView && activeTab) {
          const isCard = activeAccountInfo?.type === 'card';
          if (t.type === 'income' && t.accountId === activeTab) {
              runningActiveBalance -= t.amount;
          } else if (t.type === 'expense') {
              if (t.accountId === activeTab) {
                  runningActiveBalance += (isCard ? -t.amount : t.amount);
              } else if (activeTab === 'cash-wallet' && t.paymentMethod === 'cash') {
                  runningActiveBalance += t.amount;
              } else if (activeTab === 'digital-wallet' && t.paymentMethod === 'digital') {
                  runningActiveBalance += t.amount;
              }
          } else if (t.type === 'transfer') {
              if (t.fromAccountId === activeTab) {
                  runningActiveBalance += (isCard ? -t.amount : t.amount);
              }
              if (t.toAccountId === activeTab) {
                  runningActiveBalance -= (isCard ? -t.amount : t.amount);
              }
          }
      }

      if (t.type === 'income') {
          if (t.accountId === primaryAccount?.id) runningBank -= t.amount;
          else if (t.accountId === 'cash-wallet' || t.paymentMethod === 'cash') runningCash -= t.amount;
          else if (t.accountId === 'digital-wallet' || t.paymentMethod === 'digital') runningDigital -= t.amount;
      } else if (t.type === 'expense') {
          if (t.accountId === primaryAccount?.id) runningBank += t.amount;
          else if (t.accountId === 'cash-wallet' || t.paymentMethod === 'cash') runningCash += t.amount;
          else if (t.accountId === 'digital-wallet' || t.paymentMethod === 'digital') runningDigital += t.amount;
          else if (t.accountId && runningCards[t.accountId] !== undefined) runningCards[t.accountId] -= t.amount;
      } else if (t.type === 'transfer') {
          if (t.fromAccountId === primaryAccount?.id) runningBank += t.amount;
          else if (t.fromAccountId === 'cash-wallet') runningCash += t.amount;
          else if (t.fromAccountId === 'digital-wallet') runningDigital += t.amount;
          else if (t.fromAccountId && runningCards[t.fromAccountId] !== undefined) runningCards[t.fromAccountId] -= t.amount;
          if (t.toAccountId === primaryAccount?.id) runningBank -= t.amount;
          else if (t.toAccountId === 'cash-wallet') runningCash -= t.amount;
          else if (t.toAccountId === 'digital-wallet') runningDigital -= t.amount;
          else if (t.toAccountId && runningCards[t.toAccountId] !== undefined) runningCards[t.toAccountId] += t.amount;
      }
    }

    let displayTransactions = [...viewTransactions];
    if (startDate && endDate) {
        const interval = { start: startOfDay(new Date(startDate)), end: endOfDay(new Date(endDate)) };
        displayTransactions = displayTransactions.filter(t => {
          const d = new Date(t.date);
          return d >= interval.start && d <= interval.end;
        });
    }

    const categoryNameById = new Map(categories.map(c => [c.id, c.name]));
    const trimmedQuery = searchQuery.trim().toLowerCase();
    let matchedItemsTotal = 0;

    if (trimmedQuery) {
      displayTransactions = displayTransactions.filter(t => {
        const loanInfo = getLoanDisplayInfo(t);
        const accountName = t.type === 'transfer' ? `${getAccountName(t.fromAccountId)} -> ${getAccountName(t.toAccountId)}` : getAccountName(t.accountId, t.paymentMethod);
        const amountString = formatCurrency(t.amount);
        const description = loanInfo.description || t.description;
        const category = loanInfo.category || (t.categoryId ? categoryNameById.get(t.categoryId) : undefined) || t.category;

        const topLevelMatch =
            (t.date && format(new Date(t.date), 'dd/MM/yy').toLowerCase().includes(trimmedQuery)) ||
            (description && description.toLowerCase().includes(trimmedQuery)) ||
            (loanInfo.type && loanInfo.type.toLowerCase().includes(trimmedQuery)) ||
            (accountName && accountName.toLowerCase().includes(trimmedQuery)) ||
            (category && category.toLowerCase().includes(trimmedQuery)) ||
            (t.subcategory && t.subcategory.toLowerCase().includes(trimmedQuery)) ||
            (amountString && amountString.toLowerCase().includes(trimmedQuery)) ||
            (t.amount !== undefined && t.amount.toString().includes(trimmedQuery));

        if (t.items && t.items.length > 0) {
          const matchingItems = t.items.filter(item => {
            const itemCat = (item.categoryId ? categoryNameById.get(item.categoryId) : undefined) || item.category || "";
            const itemAmt = Number(item.amount) || 0;
            const itemAmtStr = formatCurrency(itemAmt).toLowerCase();
            return (
              (item.description && item.description.toLowerCase().includes(trimmedQuery)) ||
              (itemCat && itemCat.toLowerCase().includes(trimmedQuery)) ||
              (item.category && item.category.toLowerCase().includes(trimmedQuery)) ||
              (item.subcategory && item.subcategory.toLowerCase().includes(trimmedQuery)) ||
              itemAmtStr.includes(trimmedQuery) ||
              itemAmt.toString().includes(trimmedQuery)
            );
          });

          if (matchingItems.length > 0) {
            matchedItemsTotal += matchingItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
            return true;
          }
          if (topLevelMatch) {
            matchedItemsTotal += Number(t.amount) || 0;
            return true;
          }
          return false;
        }

        if (topLevelMatch) {
          matchedItemsTotal += Number(t.amount) || 0;
          return true;
        }
        return false;
      });
    }

    return { filteredTransactions: displayTransactions, transactionBalanceMap: balances, transactionBreakdownMap: breakdowns, searchMatchedTotal: matchedItemsTotal };
  }, [allTransactions, accounts, categories, activeTab, startDate, endDate, searchQuery, getLoanDisplayInfo, getAccountName, primaryAccount, loans, cashWalletBalance, digitalWalletBalance, getTransactionSortOrder]);

  const transactionsWithRunningBalance = useMemo(() => {
    return filteredTransactions.map(transaction => ({
        ...transaction,
        balance: transactionBalanceMap.get(transaction.id) ?? 0,
        breakdown: transactionBreakdownMap.get(transaction.id)
    }));
  }, [filteredTransactions, transactionBalanceMap, transactionBreakdownMap]);

  const totalPages = Math.ceil(transactionsWithRunningBalance.length / itemsPerPage);
  const pagedTransactions = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return transactionsWithRunningBalance.slice(startIndex, endIndex);
  }, [transactionsWithRunningBalance, currentPage, itemsPerPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [startDate, endDate, searchQuery, activeTab]);

  const handleClearFilters = () => {
    setSearchQuery("");
    setStartDate('');
    setEndDate('');
  }

  const handlePrint = () => { window.print(); }
  const handleAddClick = () => { setTransactionToEdit(null); setIsAddOrEditDialogOpen(true); };
  const handleEditClick = (transaction: Transaction) => { setTransactionToEdit(transaction); setIsAddOrEditDialogOpen(true); };

  if (userLoading || dataLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-[calc(100vh_-_22rem)] w-full" />
      </div>
    );
  }

  const getBalanceDifference = (calculatedBalance: number, actualBalance?: number | null) => {
      if (actualBalance === undefined || actualBalance === null) return null;
      let diff = calculatedBalance - actualBalance;
      if (Math.abs(diff) < 0.01) diff = 0;
      return diff;
  }
  
  const accountDataForDialog = [
    { id: 'cash-wallet', name: 'Cash Wallet', balance: cashWalletBalance },
    { id: 'digital-wallet', name: 'Digital Wallet', balance: digitalWalletBalance },
    ...accounts,
  ];

  const handleAccountClick = (accountOrWallet: Account | WalletType, name?: string, forceEcosystem?: boolean) => {
    setIsDetailsEcosystem(!!forceEcosystem);
    let accountDetails: AccountForDetails | null = null;
    if (typeof accountOrWallet === 'string') {
        accountDetails = {
            id: accountOrWallet,
            name: name || (accountOrWallet === 'cash-wallet' ? 'Cash Wallet' : 'Digital Wallet'),
            balance: accountOrWallet === 'cash-wallet' ? cashWalletBalance : digitalWalletBalance,
            walletPreferences: walletPreferences
        };
    } else {
        accountDetails = { ...accountOrWallet };
    }
    setSelectedAccountForDetails(accountDetails);
    setIsDetailsDialogOpen(true);
  };
  
  const primaryCreditCard =
    accounts.find(acc => acc.type === 'card' && acc.isPrimary) ||
    accounts.find(acc => acc.type === 'card' && acc.name.toLowerCase().includes('sbi')) ||
    accounts.find(acc => acc.type === 'card');
  const otherCreditCards = accounts.filter(acc => acc.type === 'card' && acc.id !== primaryCreditCard?.id);
  const otherBankAccounts = accounts.filter(acc => acc.type !== 'card' && !acc.isPrimary);

  const allDisplayAccounts = [...(otherBankAccounts || []), ...(otherCreditCards || [])].filter(Boolean) as Account[];
  const accountOrder = ['fed bank', 'hdfc bank', 'post bank', 'money box'];

  const sortedDisplayAccounts = [...allDisplayAccounts].sort((a, b) => {
    const aName = a.name.toLowerCase();
    const bName = b.name.toLowerCase();
    const aIndex = accountOrder.findIndex(orderName => aName.includes(orderName));
    const bIndex = accountOrder.findIndex(orderName => bName.includes(orderName));
    if (aIndex !== -1 && bIndex === -1) return -1;
    if (aIndex === -1 && bIndex !== -1) return 1;
    if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex;
    if (a.order !== undefined && b.order !== undefined) return a.order - b.order;
    return a.name.localeCompare(b.name);
  });

  const primaryAllBalance = (primaryAccount?.balance || 0) + cashWalletBalance + digitalWalletBalance;
  let primaryCardAvailable = 0;
  if(primaryCreditCard) primaryCardAvailable = (primaryCreditCard.limit || 0) - primaryCreditCard.balance;
  const rawPrimaryCardExpenditure = primaryCreditCard ? (primaryCreditCard.limit || 0) - primaryCardAvailable : 0;
  const primaryCardExpenditure = Math.abs(rawPrimaryCardExpenditure) < 0.01 ? 0 : rawPrimaryCardExpenditure;
  
  let primaryCardBalanceDifference: number | null = null;
  if (primaryCreditCard?.actualBalance !== undefined && primaryCreditCard?.actualBalance !== null) {
      primaryCardBalanceDifference = (primaryCreditCard.limit || 0) - primaryCreditCard.balance - primaryCreditCard.actualBalance;
  }

  return (
    <div className="space-y-6">
       <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid grid-cols-8 gap-3 w-full h-auto p-1 bg-transparent">
            {primaryAccount && (
                <TabsTrigger value={primaryAccount.id} asChild className="h-full p-0 col-span-4 whitespace-normal">
                    <div className={cn("rounded-lg border-2 flex flex-col p-3 items-start text-left gap-2 cursor-pointer transition-shadow h-full w-full overflow-hidden", activeTab === primaryAccount.id ? "shadow-lg border-primary bg-primary/5 dark:bg-primary/10" : "bg-card")}>
                        <div className="w-full flex justify-between items-center">
                              <h3 className="font-semibold text-base">Primary ({primaryAccount.name})</h3>
                              <span className="font-bold text-lg text-primary">{formatCurrency(primaryAllBalance)}</span>
                        </div>
                        <div className="w-full grid grid-cols-4 gap-x-3 text-left pt-2">
                            <div className="space-y-1">
                                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground whitespace-nowrap">Bank Balance</Label>
                                <div className="font-mono text-sm font-semibold cursor-pointer hover:underline" onClick={(e) => { e.stopPropagation(); handleAccountClick(primaryAccount); }}>{formatCurrency(primaryAccount.balance)}</div>
                                <Input
                                    type="number"
                                    placeholder="Actual"
                                    className="hide-number-arrows h-7 mt-1 text-xs text-left"
                                    defaultValue={primaryAccount.actualBalance ?? ''}
                                    onChange={(e) => debouncedUpdateAccount(primaryAccount.id, { actualBalance: e.target.value === '' ? null : parseFloat(e.target.value) })}
                                    onClick={(e) => e.stopPropagation()}
                                />
                                {getBalanceDifference(primaryAccount.balance, primaryAccount.actualBalance) !== null && (
                                    <p className={cn("text-[10px] font-medium pt-1", Math.abs(getBalanceDifference(primaryAccount.balance, primaryAccount.actualBalance)!) < 0.01 ? "text-green-600" : "text-red-600")}>
                                        Diff: {formatCurrency(getBalanceDifference(primaryAccount.balance, primaryAccount.actualBalance)!)}
                                    </p>
                                )}
                            </div>
                            <div className="space-y-1">
                                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground whitespace-nowrap">Digital</Label>
                                <div className="font-mono text-sm font-semibold cursor-pointer hover:underline" onClick={(e) => { e.stopPropagation(); handleAccountClick('digital-wallet', 'Digital Wallet'); }}>{formatCurrency(digitalWalletBalance)}</div>
                                <Input
                                    type="number"
                                    placeholder="Actual"
                                    className="hide-number-arrows h-7 mt-1 text-xs text-left"
                                    defaultValue={walletPreferences.digital?.balance ?? ''}
                                    onChange={(e) => debouncedUpdateWallet('digital', { balance: e.target.value === '' ? null : parseFloat(e.target.value) })}
                                    onClick={(e) => e.stopPropagation()}
                                />
                                {getBalanceDifference(digitalWalletBalance, walletPreferences.digital?.balance) !== null && (
                                    <p className={cn("text-[10px] font-medium pt-1", Math.abs(getBalanceDifference(digitalWalletBalance, walletPreferences.digital?.balance)!) < 0.01 ? "text-green-600" : "text-red-600")}>
                                        Diff: {formatCurrency(getBalanceDifference(digitalWalletBalance, walletPreferences.digital?.balance)!)}
                                    </p>
                                )}
                            </div>
                            <div className="space-y-1">
                                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground whitespace-nowrap">Cash</Label>
                                <div className="font-mono text-sm font-semibold cursor-pointer hover:underline" onClick={(e) => { e.stopPropagation(); handleAccountClick('cash-wallet', 'Cash Wallet'); }}>{formatCurrency(cashWalletBalance)}</div>
                                <Input
                                    type="number"
                                    placeholder="Actual"
                                    className="hide-number-arrows h-7 mt-1 text-xs text-left"
                                    defaultValue={walletPreferences.cash?.balance ?? ''}
                                    onChange={(e) => debouncedUpdateWallet('cash', { balance: e.target.value === '' ? null : parseFloat(e.target.value) })}
                                    onClick={(e) => e.stopPropagation()}
                                />
                                {getBalanceDifference(cashWalletBalance, walletPreferences.cash?.balance) !== null && (
                                    <p className={cn("text-[10px] font-medium pt-1", Math.abs(getBalanceDifference(cashWalletBalance, walletPreferences.cash?.balance)!) < 0.01 ? "text-green-600" : "text-red-600")}>
                                        Diff: {formatCurrency(getBalanceDifference(cashWalletBalance, walletPreferences.cash?.balance)!)}
                                    </p>
                                )}
                            </div>
                            {primaryCreditCard && (
                                <div className="space-y-1 min-w-0">
                                    <Label className="text-[10px] uppercase tracking-wider text-muted-foreground whitespace-nowrap truncate block" title={primaryCreditCard.name}>{primaryCreditCard.name || 'Credit Card'}</Label>
                                    <div className="font-mono text-sm font-semibold cursor-pointer hover:underline" onClick={(e) => { e.stopPropagation(); handleAccountClick(primaryCreditCard); }}>{formatCurrency(primaryCardAvailable)}</div>
                                    <Input
                                        type="number"
                                        placeholder="Actual Due"
                                        className="hide-number-arrows h-7 mt-1 text-xs text-left"
                                        defaultValue={primaryCreditCard.actualBalance ?? ''}
                                        onChange={(e) => debouncedUpdateAccount(primaryCreditCard.id, { actualBalance: e.target.value === '' ? null : parseFloat(e.target.value) })}
                                        onClick={(e) => e.stopPropagation()}
                                    />
                                    <p className="text-[10px] font-medium text-muted-foreground pt-1 leading-tight whitespace-normal break-words">
                                        Expenditure = <span className="inline-block font-mono">{formatCurrency(primaryCardExpenditure)}</span>
                                    </p>
                                    {primaryCardBalanceDifference !== null && (
                                        <p className={cn("text-[10px] font-medium", Math.abs(primaryCardBalanceDifference) < 0.01 ? "text-green-600" : "text-red-600")}>
                                            Diff: {formatCurrency(primaryCardBalanceDifference)}
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </TabsTrigger>
            )}
            {sortedDisplayAccounts.map((account, index) => {
                const isCard = account.type === 'card';
                const availableBalance = isCard ? (account.limit || 0) - account.balance : account.balance;
                let balanceDifference: number | null = null;
                 if (account.actualBalance !== undefined && account.actualBalance !== null) {
                    balanceDifference = isCard ? availableBalance - account.actualBalance : (account.balance - account.actualBalance);
                }
              return (
                  <TabsTrigger key={account.id} value={account.id} asChild className="h-full p-0 col-span-1">
                      <div className={cn("rounded-lg border flex flex-col p-3 items-center text-center gap-1 cursor-pointer transition-shadow h-full w-full", activeTab === account.id ? "shadow-lg ring-2 ring-primary bg-muted/50" : "bg-card", textColors[index % textColors.length])}>
                          <div className="w-full flex flex-col items-center gap-0.5">
                              <span className="font-semibold text-[10px] leading-tight px-1 uppercase tracking-tight">{account.name}</span>
                              <span onClick={(e) => { e.stopPropagation(); handleAccountClick(account as Account, account.name); }} className="font-bold text-sm cursor-pointer hover:underline">{formatCurrency(availableBalance)}</span>
                          </div>
                          <div className="w-full mt-auto space-y-1 pt-2 flex flex-col items-center">
                              <div className="space-y-1 w-full flex flex-col items-center">
                                <Label htmlFor={`actual-balance-${account.id}`} className="text-[10px] block text-muted-foreground">{isCard ? 'Actual Due' : 'Actual'}</Label>
                                <Input
                                    id={`actual-balance-${account.id}`}
                                    type="number"
                                    placeholder={isCard ? 'Due' : 'Bal'}
                                    className="hide-number-arrows h-7 text-xs w-20 text-center bg-background"
                                    defaultValue={account.actualBalance ?? ''}
                                    onChange={(e) => debouncedUpdateAccount(account.id, { actualBalance: e.target.value === '' ? null : parseFloat(e.target.value) })}
                                    onClick={(e) => e.stopPropagation()}
                                />
                              </div>
                              {balanceDifference !== null && (
                                  <div className="w-full text-center">
                                      <p className={cn("text-[10px] font-medium", Math.abs(balanceDifference) < 0.01 ? "text-green-600" : "text-red-600")}>
                                          Diff: {formatCurrency(balanceDifference)}
                                      </p>
                                  </div>
                              )}
                          </div>
                      </div>
                  </TabsTrigger>
              )
          })}
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-end gap-4 p-4 border-b print-hide">
        <Button onClick={handleAddClick} className="h-9 w-24">
            <PlusCircle className="mr-2 h-4 w-4" /> Add
        </Button>
        <div className="space-y-1">
            <Label htmlFor="reconciliation-date-input" className="text-xs flex items-center gap-2"><CalendarIcon className="h-4 w-4 text-red-600" /> Recon Date</Label>
            <Input id="reconciliation-date-input" type="date" value={reconciliationDate ? format(reconciliationDate, 'yyyy-MM-dd') : ''} onChange={(e) => {
                    const d = e.target.value ? new Date(e.target.value) : undefined;
                    if (d) handleReconciliationDateChange(new Date(d.getTime() + d.getTimezoneOffset() * 60000));
                    else handleReconciliationDateChange(undefined);
                }} className="w-full h-9" />
        </div>
        <div className="space-y-1 flex-grow">
            <Label htmlFor="search-input" className="text-xs">Search</Label>
            <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input id="search-input" type="search" placeholder="Search..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full rounded-lg pl-8 h-9" />
            </div>
        </div>
        <div className="space-y-1 flex-grow">
              <Label className="text-xs">Filter Range</Label>
              <div className="flex items-center gap-2">
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full h-9" />
                <span className="text-muted-foreground text-xs">to</span>
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full h-9" min={startDate} />
            </div>
        </div>
        <div className="flex items-center gap-2 pt-1">
            <Button onClick={() => setIsInspectorOpen(true)} variant="outline" size="sm" className="h-9 gap-1.5 text-xs font-semibold" title="Inspect account irregularities">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Inspect
            </Button>
            <Button onClick={handleClearFilters} variant="outline" size="icon" className="h-9 w-9"><XCircle className="h-4 w-4" /></Button>
            <Button onClick={handlePrint} variant="outline" size="icon" className="h-9 w-9"><Printer className="h-4 w-4" /></Button>
        </div>
      </div>
      
      {searchQuery.trim() && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs bg-muted/40 border rounded-md print-hide">
          <span className="text-muted-foreground">
            Showing <span className="font-semibold text-foreground">{filteredTransactions.length}</span> matching {filteredTransactions.length === 1 ? 'entry' : 'entries'} for <span className="font-semibold text-foreground">&ldquo;{searchQuery.trim()}&rdquo;</span>
          </span>
          <span className="font-medium">
            Matched Total: <span className="font-mono font-bold text-primary">{formatCurrency(searchMatchedTotal)}</span>
          </span>
        </div>
      )}

      <Card className="flex-1 min-h-0">
        <div className="relative overflow-auto max-h-[calc(100vh-24rem)]">
          <TransactionTable 
              transactions={pagedTransactions} 
              accountId={activeTab || ''}
              primaryAccount={primaryAccount}
              currentPage={currentPage}
              itemsPerPage={itemsPerPage}
              searchQuery={searchQuery}
              onEditTransaction={handleEditClick}
              onBalanceClick={(transaction) => {
                  if (activeTab === primaryAccount?.id && transaction.breakdown) {
                      setSelectedBreakdown(transaction.breakdown);
                      setIsBreakdownDialogOpen(true);
                  } else {
                      const activeAccount = accountDataForDialog.find(a => a.id === activeTab);
                      if (activeAccount) {
                          handleAccountClick(activeAccount as Account, activeAccount.name);
                      }
                  }
              }}
          />
        </div>
          {totalPages > 1 && (
              <CardFooter className="justify-center border-t p-4 print-hide">
                <PaginationControls currentPage={currentPage} totalPages={totalPages} setCurrentPage={setCurrentPage} />
              </CardFooter>
          )}
      </Card>
      
      <AccountDetailsDialog 
        account={selectedAccountForDetails} 
        transactions={allTransactions} 
        isOpen={isDetailsDialogOpen} 
        onOpenChange={setIsDetailsDialogOpen}
        isEcosystem={isDetailsEcosystem}
        accounts={accounts}
      />
      
      <BalanceBreakdownDialog
          isOpen={isBreakdownDialogOpen}
          onOpenChange={setIsBreakdownDialogOpen}
          breakdown={selectedBreakdown}
          primaryAccount={primaryAccount}
          primaryCreditCard={primaryCreditCard}
      />

      <AddTransactionDialog
        isOpen={isAddOrEditDialogOpen}
        onOpenChange={setIsAddOrEditDialogOpen}
        accounts={accountDataForDialog}
        transactionToEdit={transactionToEdit}
        transactions={allTransactions}
        loans={loans}
      />

      <AccountInspectorDialog
        isOpen={isInspectorOpen}
        onOpenChange={setIsInspectorOpen}
        accounts={accounts}
        transactions={allTransactions}
        categories={categories}
        loans={loans}
        referenceDate={reconciliationDate || new Date()}
      />
    </div>
  );
}

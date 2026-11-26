# Layer map (build plan §2)

```
L0 — deployed protocols (never copy/fork/redeploy)
     Seaport 1.6 · Gnosis CTF · UMA OOv3 · ERC-4337 EntryPoint v0.8 · EAS

L1 — audited bases (inherit pinned versions)
     OpenZeppelin: AccessControl, ReentrancyGuard, SafeERC20, TimelockController,
     PaymentSplitter, ERC-721/1155, UUPS

L2 — custom logic (holds/moves NO funds — authorisations only)
     PolicyAdapter · MilestoneController · ReceiptMirrorAdapter
     (later: StakeMarketFactory, StakePolicy, SlotEscrow)

L3 — custody (funds live here)
     EscrowVault (immutable) · FoodBarnVault
```

Interfaces live in `src/interfaces/`; production implementations are written only after
Phase 0 exits (see Phase-0 plan §0).

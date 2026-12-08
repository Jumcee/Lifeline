use anchor_lang::prelude::*;

declare_id!("11111111111111111111111111111111");

/// MODE C: receipts-only. This program records policies, alerts and user-signed
/// rescue receipts. It contains no Phoenix CPI and no path that can trade.
pub const STATUS_ACTIVE: u8 = 0;
pub const STATUS_PAUSED: u8 = 1;
pub const STATUS_REVOKED: u8 = 2;

pub const MODE_PERMISSIONLESS: u8 = 0;
pub const MODE_ALLOWLISTED: u8 = 1;

pub const KIND_ALERT_WARNING: u8 = 0;
pub const KIND_ALERT_CRITICAL: u8 = 1;
pub const KIND_RESCUE_ADD_COLLATERAL: u8 = 2;
pub const KIND_RESCUE_REDUCE_MANUAL: u8 = 3;

pub const MAX_ASSETS: usize = 8;
pub const MAX_EXPIRY_SECONDS: i64 = 90 * 24 * 60 * 60;

#[program]
pub mod lifeline_guardian {
    use super::*;

    pub fn init_policy(ctx: Context<InitPolicy>, params: PolicyParams) -> Result<()> {
        params.validate(Clock::get()?.unix_timestamp)?;
        let policy = &mut ctx.accounts.policy;
        policy.version = 1;
        policy.owner = ctx.accounts.owner.key();
        policy.trader_pda_index = params.trader_pda_index;
        policy.subaccount_index = params.subaccount_index;
        policy.trader_account = params.trader_account;
        policy.status = STATUS_ACTIVE;
        policy.mode = params.mode;
        policy.keeper = params.keeper;
        policy.allowed_asset_ids = params.allowed_asset_ids;
        policy.allowed_count = params.allowed_count;
        policy.trigger_health_bps = params.trigger_health_bps;
        policy.target_health_bps = params.target_health_bps;
        policy.max_reduce_bps_per_call = params.max_reduce_bps_per_call;
        policy.window_slots = params.window_slots;
        policy.window_budget_bps = params.window_budget_bps;
        policy.window_start_slot = Clock::get()?.slot;
        policy.window_used_bps = 0;
        policy.cooldown_slots = params.cooldown_slots;
        policy.last_exec_slot = 0;
        policy.max_slippage_bps = params.max_slippage_bps;
        policy.expires_at = params.expires_at;
        policy.last_alert_slot = 0;
        policy.next_seq = 0;
        policy.created_at = Clock::get()?.unix_timestamp;
        policy.bump = ctx.bumps.policy;

        emit!(PolicyInitialized {
            policy: policy.key(),
            owner: policy.owner,
            trader_account: policy.trader_account,
            mode: policy.mode,
        });
        Ok(())
    }

    pub fn update_policy(ctx: Context<OwnerPolicy>, params: PolicyUpdateParams) -> Result<()> {
        params.validate(Clock::get()?.unix_timestamp)?;
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status == STATUS_ACTIVE,
            GuardianError::PolicyNotActive
        );
        policy.mode = params.mode;
        policy.keeper = params.keeper;
        policy.allowed_asset_ids = params.allowed_asset_ids;
        policy.allowed_count = params.allowed_count;
        policy.trigger_health_bps = params.trigger_health_bps;
        policy.target_health_bps = params.target_health_bps;
        policy.max_reduce_bps_per_call = params.max_reduce_bps_per_call;
        policy.window_slots = params.window_slots;
        policy.window_budget_bps = params.window_budget_bps;
        policy.window_start_slot = Clock::get()?.slot;
        policy.window_used_bps = 0;
        policy.cooldown_slots = params.cooldown_slots;
        policy.max_slippage_bps = params.max_slippage_bps;
        policy.expires_at = params.expires_at;
        Ok(())
    }

    pub fn pause(ctx: Context<OwnerPolicy>) -> Result<()> {
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status == STATUS_ACTIVE,
            GuardianError::PolicyNotActive
        );
        policy.status = STATUS_PAUSED;
        emit!(PolicyStatusChanged {
            policy: policy.key(),
            status: policy.status,
        });
        Ok(())
    }

    pub fn resume(ctx: Context<OwnerPolicy>) -> Result<()> {
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status == STATUS_PAUSED,
            GuardianError::PolicyNotPaused
        );
        require!(
            Clock::get()?.unix_timestamp < policy.expires_at,
            GuardianError::PolicyExpired
        );
        policy.status = STATUS_ACTIVE;
        emit!(PolicyStatusChanged {
            policy: policy.key(),
            status: policy.status,
        });
        Ok(())
    }

    pub fn revoke(ctx: Context<OwnerPolicy>) -> Result<()> {
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status != STATUS_REVOKED,
            GuardianError::PolicyRevoked
        );
        policy.status = STATUS_REVOKED;
        emit!(PolicyStatusChanged {
            policy: policy.key(),
            status: policy.status,
        });
        Ok(())
    }

    pub fn close_policy(ctx: Context<ClosePolicy>) -> Result<()> {
        let policy = &ctx.accounts.policy;
        require!(
            policy.status != STATUS_ACTIVE,
            GuardianError::PolicyNotClosable
        );
        emit!(PolicyClosed {
            policy: policy.key(),
            owner: policy.owner,
        });
        Ok(())
    }

    pub fn record_alert(
        ctx: Context<RecordAlert>,
        kind: u8,
        health_bps: u16,
        liq_prob_bps: u16,
        liq_distance_bps: u16,
        mark_price_e6: u64,
    ) -> Result<()> {
        require!(
            kind == KIND_ALERT_WARNING || kind == KIND_ALERT_CRITICAL,
            GuardianError::InvalidReceiptKind
        );
        require!(
            health_bps <= 10_000 && liq_prob_bps <= 10_000 && liq_distance_bps <= 10_000,
            GuardianError::InvalidHealth
        );
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status == STATUS_ACTIVE,
            GuardianError::PolicyNotActive
        );
        require_keys_eq!(
            policy.keeper,
            ctx.accounts.keeper.key(),
            GuardianError::Unauthorized
        );

        let slot = Clock::get()?.slot;
        require!(
            policy.last_alert_slot == 0
                || slot.saturating_sub(policy.last_alert_slot) >= policy.cooldown_slots,
            GuardianError::CooldownActive
        );

        let seq = policy.next_seq;
        let receipt = &mut ctx.accounts.receipt;
        receipt.policy = policy.key();
        receipt.owner = policy.owner;
        receipt.seq = seq;
        receipt.kind = kind;
        receipt.asset_id = 0;
        receipt.pre_health_bps = health_bps;
        receipt.post_health_bps = 0;
        receipt.pre_position_base_lots = 0;
        receipt.post_position_base_lots = 0;
        receipt.mark_price_e6 = mark_price_e6;
        receipt.amount_e6 = 0;
        receipt.liq_prob_bps = liq_prob_bps;
        receipt.liq_distance_bps = liq_distance_bps;
        receipt.slot = slot;
        receipt.ts = Clock::get()?.unix_timestamp;
        receipt.executor = ctx.accounts.keeper.key();
        receipt.ref_sig = [0u8; 64];
        receipt.bump = ctx.bumps.receipt;

        policy.next_seq = seq.checked_add(1).ok_or(GuardianError::Overflow)?;
        policy.last_alert_slot = slot;

        emit!(AlertRecorded {
            policy: policy.key(),
            seq,
            kind,
            health_bps,
            liq_prob_bps,
            liq_distance_bps,
        });
        Ok(())
    }

    pub fn record_rescue(
        ctx: Context<RecordRescue>,
        kind: u8,
        amount_e6: u64,
        post_health_bps: u16,
        mark_price_e6: u64,
        ref_sig: [u8; 64],
    ) -> Result<()> {
        require!(
            kind == KIND_RESCUE_ADD_COLLATERAL || kind == KIND_RESCUE_REDUCE_MANUAL,
            GuardianError::InvalidReceiptKind
        );
        require!(post_health_bps <= 10_000, GuardianError::InvalidHealth);
        let policy = &mut ctx.accounts.policy;
        require!(
            policy.status != STATUS_REVOKED,
            GuardianError::PolicyRevoked
        );

        let seq = policy.next_seq;
        let receipt = &mut ctx.accounts.receipt;
        receipt.policy = policy.key();
        receipt.owner = policy.owner;
        receipt.seq = seq;
        receipt.kind = kind;
        receipt.asset_id = 0;
        receipt.pre_health_bps = 0;
        receipt.post_health_bps = post_health_bps;
        receipt.pre_position_base_lots = 0;
        receipt.post_position_base_lots = 0;
        receipt.mark_price_e6 = mark_price_e6;
        receipt.amount_e6 = amount_e6;
        receipt.liq_prob_bps = 0;
        receipt.liq_distance_bps = 0;
        receipt.slot = Clock::get()?.slot;
        receipt.ts = Clock::get()?.unix_timestamp;
        receipt.executor = ctx.accounts.owner.key();
        receipt.ref_sig = ref_sig;
        receipt.bump = ctx.bumps.receipt;

        policy.next_seq = seq.checked_add(1).ok_or(GuardianError::Overflow)?;

        emit!(RescueRecorded {
            policy: policy.key(),
            seq,
            kind,
            amount_e6,
            post_health_bps,
        });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitPolicy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        init,
        payer = owner,
        space = 8 + Policy::INIT_SPACE,
        seeds = [b"policy", owner.key().as_ref()],
        bump
    )]
    pub policy: Account<'info, Policy>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OwnerPolicy<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub policy: Account<'info, Policy>,
}

#[derive(Accounts)]
pub struct ClosePolicy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner, close = owner)]
    pub policy: Account<'info, Policy>,
}

#[derive(Accounts)]
pub struct RecordAlert<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,
    #[account(mut, has_one = keeper)]
    pub policy: Account<'info, Policy>,
    #[account(
        init,
        payer = keeper,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [
            b"receipt",
            policy.key().as_ref(),
            &policy.next_seq.to_le_bytes()
        ],
        bump
    )]
    pub receipt: Account<'info, Receipt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RecordRescue<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub policy: Account<'info, Policy>,
    #[account(
        init,
        payer = owner,
        space = 8 + Receipt::INIT_SPACE,
        seeds = [
            b"receipt",
            policy.key().as_ref(),
            &policy.next_seq.to_le_bytes()
        ],
        bump
    )]
    pub receipt: Account<'info, Receipt>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub version: u8,
    pub owner: Pubkey,
    pub trader_pda_index: u8,
    pub subaccount_index: u8,
    pub trader_account: Pubkey,
    pub status: u8,
    pub mode: u8,
    pub keeper: Pubkey,
    pub allowed_asset_ids: [u32; MAX_ASSETS],
    pub allowed_count: u8,
    pub trigger_health_bps: u16,
    pub target_health_bps: u16,
    pub max_reduce_bps_per_call: u16,
    pub window_slots: u64,
    pub window_budget_bps: u16,
    pub window_start_slot: u64,
    pub window_used_bps: u16,
    pub cooldown_slots: u64,
    pub last_exec_slot: u64,
    pub max_slippage_bps: u16,
    pub expires_at: i64,
    pub last_alert_slot: u64,
    pub next_seq: u64,
    pub created_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub seq: u64,
    pub kind: u8,
    pub asset_id: u32,
    pub pre_health_bps: u16,
    pub post_health_bps: u16,
    pub pre_position_base_lots: i64,
    pub post_position_base_lots: i64,
    pub mark_price_e6: u64,
    pub amount_e6: u64,
    pub liq_prob_bps: u16,
    pub liq_distance_bps: u16,
    pub slot: u64,
    pub ts: i64,
    pub executor: Pubkey,
    pub ref_sig: [u8; 64],
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct PolicyParams {
    pub trader_pda_index: u8,
    pub subaccount_index: u8,
    pub trader_account: Pubkey,
    pub mode: u8,
    pub keeper: Pubkey,
    pub allowed_asset_ids: [u32; MAX_ASSETS],
    pub allowed_count: u8,
    pub trigger_health_bps: u16,
    pub target_health_bps: u16,
    pub max_reduce_bps_per_call: u16,
    pub window_slots: u64,
    pub window_budget_bps: u16,
    pub cooldown_slots: u64,
    pub max_slippage_bps: u16,
    pub expires_at: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct PolicyUpdateParams {
    pub mode: u8,
    pub keeper: Pubkey,
    pub allowed_asset_ids: [u32; MAX_ASSETS],
    pub allowed_count: u8,
    pub trigger_health_bps: u16,
    pub target_health_bps: u16,
    pub max_reduce_bps_per_call: u16,
    pub window_slots: u64,
    pub window_budget_bps: u16,
    pub cooldown_slots: u64,
    pub max_slippage_bps: u16,
    pub expires_at: i64,
}

impl PolicyParams {
    pub fn validate(&self, now: i64) -> Result<()> {
        require!(
            self.trader_account != Pubkey::default(),
            GuardianError::InvalidTraderAccount
        );
        require!(
            self.mode == MODE_PERMISSIONLESS || self.mode == MODE_ALLOWLISTED,
            GuardianError::InvalidMode
        );
        if self.mode == MODE_ALLOWLISTED {
            require!(
                self.keeper != Pubkey::default(),
                GuardianError::InvalidKeeper
            );
        }
        validate_policy_bounds(
            self.allowed_asset_ids,
            self.allowed_count,
            self.trigger_health_bps,
            self.target_health_bps,
            self.max_reduce_bps_per_call,
            self.window_slots,
            self.window_budget_bps,
            self.cooldown_slots,
            self.max_slippage_bps,
            self.expires_at,
            now,
        )
    }
}

impl PolicyUpdateParams {
    pub fn validate(&self, now: i64) -> Result<()> {
        require!(
            self.mode == MODE_PERMISSIONLESS || self.mode == MODE_ALLOWLISTED,
            GuardianError::InvalidMode
        );
        if self.mode == MODE_ALLOWLISTED {
            require!(
                self.keeper != Pubkey::default(),
                GuardianError::InvalidKeeper
            );
        }
        validate_policy_bounds(
            self.allowed_asset_ids,
            self.allowed_count,
            self.trigger_health_bps,
            self.target_health_bps,
            self.max_reduce_bps_per_call,
            self.window_slots,
            self.window_budget_bps,
            self.cooldown_slots,
            self.max_slippage_bps,
            self.expires_at,
            now,
        )
    }
}

#[allow(clippy::too_many_arguments)]
fn validate_policy_bounds(
    allowed_asset_ids: [u32; MAX_ASSETS],
    allowed_count: u8,
    trigger_health_bps: u16,
    target_health_bps: u16,
    max_reduce_bps_per_call: u16,
    window_slots: u64,
    window_budget_bps: u16,
    cooldown_slots: u64,
    max_slippage_bps: u16,
    expires_at: i64,
    now: i64,
) -> Result<()> {
    require!(
        (1..=MAX_ASSETS as u8).contains(&allowed_count),
        GuardianError::InvalidAssetCount
    );
    let mut index = 0usize;
    while index < allowed_count as usize {
        let mut other = index + 1;
        while other < allowed_count as usize {
            require!(
                allowed_asset_ids[index] != allowed_asset_ids[other],
                GuardianError::DuplicateAsset
            );
            other += 1;
        }
        index += 1;
    }
    require!(
        (500..=4_000).contains(&trigger_health_bps),
        GuardianError::InvalidBounds
    );
    require!(
        target_health_bps > trigger_health_bps && target_health_bps <= 8_000,
        GuardianError::InvalidBounds
    );
    require!(
        (100..=5_000).contains(&max_reduce_bps_per_call),
        GuardianError::InvalidBounds
    );
    require!(
        window_budget_bps >= max_reduce_bps_per_call && window_budget_bps <= 10_000,
        GuardianError::InvalidBounds
    );
    require!(window_slots >= 10, GuardianError::InvalidBounds);
    require!(cooldown_slots >= 10, GuardianError::InvalidBounds);
    require!(
        (10..=500).contains(&max_slippage_bps),
        GuardianError::InvalidBounds
    );
    require!(
        expires_at > now && expires_at <= now.saturating_add(MAX_EXPIRY_SECONDS),
        GuardianError::InvalidExpiry
    );
    Ok(())
}

#[event]
pub struct PolicyInitialized {
    pub policy: Pubkey,
    pub owner: Pubkey,
    pub trader_account: Pubkey,
    pub mode: u8,
}

#[event]
pub struct PolicyStatusChanged {
    pub policy: Pubkey,
    pub status: u8,
}

#[event]
pub struct PolicyClosed {
    pub policy: Pubkey,
    pub owner: Pubkey,
}

#[event]
pub struct AlertRecorded {
    pub policy: Pubkey,
    pub seq: u64,
    pub kind: u8,
    pub health_bps: u16,
    pub liq_prob_bps: u16,
    pub liq_distance_bps: u16,
}

#[event]
pub struct RescueRecorded {
    pub policy: Pubkey,
    pub seq: u64,
    pub kind: u8,
    pub amount_e6: u64,
    pub post_health_bps: u16,
}

#[error_code]
pub enum GuardianError {
    #[msg("unauthorized")]
    Unauthorized,
    #[msg("invalid bounds")]
    InvalidBounds,
    #[msg("invalid receipt kind")]
    InvalidReceiptKind,
    #[msg("invalid health value")]
    InvalidHealth,
    #[msg("policy is not active")]
    PolicyNotActive,
    #[msg("policy is not paused")]
    PolicyNotPaused,
    #[msg("policy is revoked")]
    PolicyRevoked,
    #[msg("policy must be paused or revoked before closing")]
    PolicyNotClosable,
    #[msg("policy has expired")]
    PolicyExpired,
    #[msg("cooldown is still active")]
    CooldownActive,
    #[msg("invalid mode")]
    InvalidMode,
    #[msg("allowlisted mode requires a keeper")]
    InvalidKeeper,
    #[msg("invalid trader account")]
    InvalidTraderAccount,
    #[msg("allowed asset count must be 1..=8")]
    InvalidAssetCount,
    #[msg("duplicate allowed asset")]
    DuplicateAsset,
    #[msg("expiry must be within the next 90 days")]
    InvalidExpiry,
    #[msg("arithmetic overflow")]
    Overflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> PolicyParams {
        let mut allowed = [0u32; MAX_ASSETS];
        allowed[0] = 1;
        allowed[1] = 2;
        PolicyParams {
            trader_pda_index: 0,
            subaccount_index: 0,
            trader_account: Pubkey::new_from_array([7u8; 32]),
            mode: MODE_ALLOWLISTED,
            keeper: Pubkey::new_from_array([9u8; 32]),
            allowed_asset_ids: allowed,
            allowed_count: 2,
            trigger_health_bps: 1_500,
            target_health_bps: 3_000,
            max_reduce_bps_per_call: 2_500,
            window_slots: 9_000,
            window_budget_bps: 7_500,
            cooldown_slots: 20,
            max_slippage_bps: 150,
            expires_at: 1_700_000_000 + 30 * 24 * 60 * 60,
        }
    }

    #[test]
    fn accepts_valid_policy_bounds() {
        assert!(params().validate(1_700_000_000).is_ok());
    }

    #[test]
    fn rejects_out_of_range_bounds() {
        let mut candidate = params();
        candidate.trigger_health_bps = 100;
        assert!(candidate.validate(1_700_000_000).is_err());

        let mut candidate = params();
        candidate.target_health_bps = 1_000;
        assert!(candidate.validate(1_700_000_000).is_err());

        let mut candidate = params();
        candidate.max_reduce_bps_per_call = 5_001;
        assert!(candidate.validate(1_700_000_000).is_err());
    }

    #[test]
    fn rejects_duplicate_and_empty_assets() {
        let mut candidate = params();
        candidate.allowed_asset_ids[1] = candidate.allowed_asset_ids[0];
        assert!(candidate.validate(1_700_000_000).is_err());

        let mut candidate = params();
        candidate.allowed_count = 0;
        assert!(candidate.validate(1_700_000_000).is_err());
    }

    #[test]
    fn rejects_allowlisted_policy_without_keeper() {
        let mut candidate = params();
        candidate.keeper = Pubkey::default();
        assert!(candidate.validate(1_700_000_000).is_err());
    }

    #[test]
    fn rejects_expired_or_too_distant_expiry() {
        let mut candidate = params();
        candidate.expires_at = 1_700_000_000;
        assert!(candidate.validate(1_700_000_000).is_err());

        let mut candidate = params();
        candidate.expires_at = 1_700_000_000 + MAX_EXPIRY_SECONDS + 1;
        assert!(candidate.validate(1_700_000_000).is_err());
    }

    #[test]
    fn classifies_receipt_kinds() {
        assert!(KIND_ALERT_WARNING <= KIND_ALERT_CRITICAL);
        assert!(KIND_RESCUE_ADD_COLLATERAL <= KIND_RESCUE_REDUCE_MANUAL);
        assert!(KIND_RESCUE_ADD_COLLATERAL > KIND_ALERT_CRITICAL);
    }
}

use anchor_lang::prelude::*;

declare_id!("QnGoT9yvgVQkJ5DCQF55vVbJxDBM6i683vANbLcVicW");

#[program]
pub mod neuro_vault {
    use super::*;

    // No initialize_config params needed from user beyond authority (auto-derived)
    // This is a global config PDA for the program
    pub fn initialize_config(ctx: Context<InitializeConfig>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.bump = ctx.bumps.config;
        config.authority = ctx.accounts.authority.key();
        config.is_active = true;
        config.is_paused = false;
        config.version = 1;
        Ok(())
    }

    pub fn initialize_vault(ctx: Context<InitializeVault>, risk_score: u8) -> Result<()> {
        require!(risk_score <= 100, ErrorCode::InvalidRiskScore);

        let vault = &mut ctx.accounts.vault;
        vault.owner = ctx.accounts.owner.key();
        vault.risk_tolerance_score = risk_score;
        vault.total_deposited = 0;
        vault.bump = ctx.bumps.vault;
        vault.created_at = Clock::get()?.unix_timestamp;

        emit!(VaultInitialized {
            owner: ctx.accounts.owner.key(),
            risk_score,
        });

        Ok(())
    }

    pub fn update_risk(ctx: Context<UpdateRisk>, new_score: u8) -> Result<()> {
        require!(new_score <= 100, ErrorCode::InvalidRiskScore);

        let vault = &mut ctx.accounts.vault;
        let old_score = vault.risk_tolerance_score;
        vault.risk_tolerance_score = new_score;

        emit!(RiskUpdated {
            owner: ctx.accounts.owner.key(),
            old_score,
            new_score,
        });

        Ok(())
    }

    pub fn deposit_tracking(ctx: Context<DepositTracking>, amount: u64) -> Result<()> {
        require!(amount > 0, ErrorCode::InvalidAmount);

        let vault = &mut ctx.accounts.vault;
        vault.total_deposited = vault
            .total_deposited
            .checked_add(amount)
            .ok_or(ErrorCode::Overflow)?;

        emit!(DepositTracked {
            owner: ctx.accounts.owner.key(),
            amount,
            new_total: vault.total_deposited,
        });

        Ok(())
    }

    /// Write the spoken policy. The agent may only prepare a transaction that
    /// fits these numbers; the wallet still signs every movement.
    pub fn initialize_mandate(
        ctx: Context<InitializeMandate>,
        max_per_action_usd: u64,
        period_budget_usd: u64,
        expires_at: i64,
        stables_only: bool,
        allow_jito: bool,
        allow_kamino: bool,
    ) -> Result<()> {
        require!(max_per_action_usd > 0, ErrorCode::InvalidAmount);
        require!(period_budget_usd >= max_per_action_usd, ErrorCode::InvalidAmount);
        require!(allow_jito || allow_kamino, ErrorCode::InvalidAmount);

        let mandate = &mut ctx.accounts.mandate;
        mandate.owner = ctx.accounts.owner.key();
        mandate.paused = false;
        mandate.stables_only = stables_only;
        mandate.allow_jito = allow_jito;
        mandate.allow_kamino = allow_kamino;
        mandate.max_per_action_usd = max_per_action_usd;
        mandate.period_budget_usd = period_budget_usd;
        mandate.spent_period_usd = 0;
        mandate.period_started_at = Clock::get()?.unix_timestamp;
        mandate.expires_at = expires_at;
        mandate.pro_expires_at = 0;
        mandate.bump = ctx.bumps.mandate;

        emit!(MandateSet {
            owner: mandate.owner,
            max_per_action_usd,
            period_budget_usd,
            stables_only,
            allow_jito,
            allow_kamino,
        });
        Ok(())
    }

    pub fn update_mandate(
        ctx: Context<UpdateMandate>,
        max_per_action_usd: u64,
        period_budget_usd: u64,
        expires_at: i64,
        stables_only: bool,
        allow_jito: bool,
        allow_kamino: bool,
    ) -> Result<()> {
        require!(max_per_action_usd > 0, ErrorCode::InvalidAmount);
        require!(period_budget_usd >= max_per_action_usd, ErrorCode::InvalidAmount);
        require!(allow_jito || allow_kamino, ErrorCode::InvalidAmount);

        let mandate = &mut ctx.accounts.mandate;
        mandate.stables_only = stables_only;
        mandate.allow_jito = allow_jito;
        mandate.allow_kamino = allow_kamino;
        mandate.max_per_action_usd = max_per_action_usd;
        mandate.period_budget_usd = period_budget_usd;
        mandate.expires_at = expires_at;

        emit!(MandateSet {
            owner: mandate.owner,
            max_per_action_usd,
            period_budget_usd,
            stables_only,
            allow_jito,
            allow_kamino,
        });
        Ok(())
    }

    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        ctx.accounts.mandate.paused = paused;
        Ok(())
    }

    /// Owner confirms a placement that already cleared the cap, so the
    /// daily budget moves on-chain. The agent cannot call this.
    pub fn record_spend(ctx: Context<RecordSpend>, amount_usd: u64) -> Result<()> {
        require!(amount_usd > 0, ErrorCode::InvalidAmount);
        let mandate = &mut ctx.accounts.mandate;
        require!(!mandate.paused, ErrorCode::Paused);
        let now = Clock::get()?.unix_timestamp;
        if mandate.expires_at > 0 {
            require!(now <= mandate.expires_at, ErrorCode::Expired);
        }
        require!(amount_usd <= mandate.max_per_action_usd, ErrorCode::CapExceeded);

        if now.saturating_sub(mandate.period_started_at) >= 86_400 {
            mandate.spent_period_usd = 0;
            mandate.period_started_at = now;
        }
        let next = mandate
            .spent_period_usd
            .checked_add(amount_usd)
            .ok_or(ErrorCode::Overflow)?;
        require!(next <= mandate.period_budget_usd, ErrorCode::BudgetExceeded);
        mandate.spent_period_usd = next;

        emit!(SpendRecorded {
            owner: mandate.owner,
            amount_usd,
            spent_period_usd: next,
        });
        Ok(())
    }

    /// One config for the whole program. Its authority is the only treasury
    /// `activate_pro` will pay. A user cannot create a second one.
    pub fn initialize_global_config(ctx: Context<InitializeGlobalConfig>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.bump = ctx.bumps.config;
        config.authority = ctx.accounts.authority.key();
        config.is_active = true;
        config.is_paused = false;
        config.version = 1;
        Ok(())
    }

    /// Pay Pro in the same transaction that stores the entitlement.
    /// `price_lamports` must be at least 0.5 SOL. The treasury has to be
    /// the global config authority, so a caller cannot redirect the payment.
    pub fn activate_pro(
        ctx: Context<ActivatePro>,
        price_lamports: u64,
        duration_secs: i64,
    ) -> Result<()> {
        require!(price_lamports >= 500_000_000, ErrorCode::InvalidAmount);
        require!(
            duration_secs > 0 && duration_secs <= 31_536_000,
            ErrorCode::InvalidDuration
        );
        require_keys_eq!(
            ctx.accounts.treasury.key(),
            ctx.accounts.config.authority,
            ErrorCode::BadTreasury
        );

        anchor_lang::system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                anchor_lang::system_program::Transfer {
                    from: ctx.accounts.owner.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                },
            ),
            price_lamports,
        )?;

        let now = Clock::get()?.unix_timestamp;
        let mandate = &mut ctx.accounts.mandate;
        let base = if mandate.pro_expires_at > now {
            mandate.pro_expires_at
        } else {
            now
        };
        mandate.pro_expires_at = base
            .checked_add(duration_secs)
            .ok_or(ErrorCode::Overflow)?;

        emit!(ProActivated {
            owner: mandate.owner,
            pro_expires_at: mandate.pro_expires_at,
        });
        Ok(())
    }
}

// ── Global Config ──────────────────────────────────────────────────────

#[account]
pub struct Config {
    pub bump: u8,
    pub authority: Pubkey,
    pub is_active: bool,
    pub is_paused: bool,
    pub version: u8,
}

impl Config {
    pub const LEN: usize = 1 + 32 + 1 + 1 + 1;
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(
        init,
        seeds = [b"config", authority.key().as_ref()],
        bump,
        payer = authority,
        space = 8 + Config::LEN,
    )]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

// ── User Vault Account ──────────────────────────────────────────────��─

#[account]
pub struct UserVault {
    pub owner: Pubkey,
    pub risk_tolerance_score: u8,
    pub total_deposited: u64,
    pub bump: u8,
    pub created_at: i64,
}

impl UserVault {
    pub const LEN: usize = 32 + 1 + 8 + 1 + 8;
}

/// Spoken policy. Seeds: [owner, "mandate"].
/// Dollar amounts are whole USD. `expires_at` and `pro_expires_at` are unix
/// seconds; zero means "no expiry" for the policy and "not Pro" for the plan.
#[account]
pub struct Mandate {
    pub owner: Pubkey,
    pub paused: bool,
    pub stables_only: bool,
    pub allow_jito: bool,
    pub allow_kamino: bool,
    pub max_per_action_usd: u64,
    pub period_budget_usd: u64,
    pub spent_period_usd: u64,
    pub period_started_at: i64,
    pub expires_at: i64,
    pub pro_expires_at: i64,
    pub bump: u8,
}

impl Mandate {
    pub const LEN: usize = 32 + 1 + 1 + 1 + 1 + 8 + 8 + 8 + 8 + 8 + 8 + 1;
}

// ── Context Structs ───────────────────────────────────────────────────

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(
        init,
        seeds = [owner.key().as_ref(), b"vault"],
        bump,
        payer = owner,
        space = 8 + UserVault::LEN,
    )]
    pub vault: Account<'info, UserVault>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateRisk<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"vault"],
        bump = vault.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub vault: Account<'info, UserVault>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct DepositTracking<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"vault"],
        bump = vault.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub vault: Account<'info, UserVault>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct InitializeGlobalConfig<'info> {
    #[account(
        init,
        seeds = [b"neuro-config"],
        bump,
        payer = authority,
        space = 8 + Config::LEN,
    )]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializeMandate<'info> {
    #[account(
        init,
        seeds = [owner.key().as_ref(), b"mandate"],
        bump,
        payer = owner,
        space = 8 + Mandate::LEN,
    )]
    pub mandate: Account<'info, Mandate>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateMandate<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"mandate"],
        bump = mandate.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub mandate: Account<'info, Mandate>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct SetPaused<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"mandate"],
        bump = mandate.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub mandate: Account<'info, Mandate>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct RecordSpend<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"mandate"],
        bump = mandate.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub mandate: Account<'info, Mandate>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct ActivatePro<'info> {
    #[account(
        mut,
        seeds = [owner.key().as_ref(), b"mandate"],
        bump = mandate.bump,
        has_one = owner @ ErrorCode::Unauthorized,
    )]
    pub mandate: Account<'info, Mandate>,
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(
        seeds = [b"neuro-config"],
        bump = config.bump,
    )]
    pub config: Account<'info, Config>,
    /// CHECK: must equal `config.authority`. Enforced in the instruction.
    #[account(mut)]
    pub treasury: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

// ── Events ────────────────────────────────────────────────────────────

#[event]
pub struct VaultInitialized {
    pub owner: Pubkey,
    pub risk_score: u8,
}

#[event]
pub struct RiskUpdated {
    pub owner: Pubkey,
    pub old_score: u8,
    pub new_score: u8,
}

#[event]
pub struct DepositTracked {
    pub owner: Pubkey,
    pub amount: u64,
    pub new_total: u64,
}

#[event]
pub struct MandateSet {
    pub owner: Pubkey,
    pub max_per_action_usd: u64,
    pub period_budget_usd: u64,
    pub stables_only: bool,
    pub allow_jito: bool,
    pub allow_kamino: bool,
}

#[event]
pub struct SpendRecorded {
    pub owner: Pubkey,
    pub amount_usd: u64,
    pub spent_period_usd: u64,
}

#[event]
pub struct ProActivated {
    pub owner: Pubkey,
    pub pro_expires_at: i64,
}

// ── Error Codes ──────────────────────────────────────────────────���────

#[error_code]
pub enum ErrorCode {
    #[msg("Risk score must be between 0 and 100")]
    InvalidRiskScore,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Not the vault owner")]
    Unauthorized,
    #[msg("Mandate is paused")]
    Paused,
    #[msg("Mandate has expired")]
    Expired,
    #[msg("Amount exceeds the per-action cap")]
    CapExceeded,
    #[msg("Amount exceeds the remaining period budget")]
    BudgetExceeded,
    #[msg("Pro duration is out of range")]
    InvalidDuration,
    #[msg("Treasury is not the config authority")]
    BadTreasury,
}

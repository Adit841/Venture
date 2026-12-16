import { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { DateReviewPanel } from '@/components/admin/date-review-panel';
import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { ProofPreview } from '@/components/quests/proof-preview';
import { FreezeBanner } from '@/components/system/freeze-banner';
import {
  ADMIN_QUEST_REWARD,
  BODYWEIGHT_EXERCISE_CATALOGUE,
  SAFETY_COPY,
  WORKLOAD_LIMITS,
  adminQuestRewardOptions,
} from '@/constants/safety';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { ISO_WEEKDAYS } from '@/constants/weekdays';
import { DEFAULT_ADMIN_PIN } from '@/db/queries';
import { useAdmin } from '@/hooks/use-admin';
import { useResponsive } from '@/hooks/use-responsive';
import type {
  AdminPanel,
  BossObjectiveType,
  ProofType,
  QuestCategory,
  Rank,
  RankRequirement,
  RankTrialType,
  Reward,
} from '@/types/hunter';
import { startOfLocalWeek } from '@/utils/local-date';

function confirmAction(title: string, message: string, onConfirm: () => void): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', style: 'destructive', onPress: onConfirm },
  ]);
}

function formatSubmittedAt(iso: string | null, questDate: string): string {
  if (!iso) {
    return `Quest date ${questDate}`;
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return `Submitted ${iso}`;
  }
  return `Submitted ${parsed.toLocaleString()}`;
}

const PANELS: { key: AdminPanel; label: string; short: string }[] = [
  { key: 'overview', label: 'OVERVIEW', short: 'HOME' },
  { key: 'date', label: 'DATE', short: 'DATE' },
  { key: 'quests', label: 'QUESTS', short: 'QUESTS' },
  { key: 'bosses', label: 'BOSSES', short: 'BOSS' },
  { key: 'special', label: 'SPECIAL', short: 'SPECIAL' },
  { key: 'rewards', label: 'REWARDS', short: 'REWARDS' },
  { key: 'approvals', label: 'APPROVALS', short: 'APPROVE' },
  { key: 'ranks', label: 'RANKS', short: 'RANKS' },
  { key: 'settings', label: 'SETTINGS', short: 'SETTINGS' },
];

const TRIAL_TYPES: RankTrialType[] = ['reps', 'duration', 'quest', 'custom'];
const OBJECTIVE_TYPES: BossObjectiveType[] = ['quest_template', 'benchmark', 'custom'];
const PROOF_TYPES: ProofType[] = ['none', 'photo', 'video', 'note'];
const QUEST_CATEGORIES: QuestCategory[] = ['physical', 'intelligence', 'discipline'];
const QUEST_REWARD_OPTIONS = adminQuestRewardOptions();

export default function AdminScreen() {
  const {
    unlocked,
    needsPinChange,
    pinError,
    freeze,
    gapPreview,
    dateActionError,
    dateActionBusy,
    overview,
    templates,
    rewards,
    requests,
    questApprovals,
    bossApprovals,
    specialApprovals,
    bossConfigs,
    bossHistory,
    specialQuests,
    specialAttempts,
    rankRequirements,
    rankTrials,
    rankProgress,
    restDay,
    shields,
    failedDates,
    hunterGold,
    dailyCaps,
    loading,
    rewardActionError,
    rankActionError,
    bossActionError,
    specialActionError,
    safetyActionError,
    unlock,
    changeAdminPin,
    lock,
    resolveDateGap,
    recoverDeviceDate,
    toggleReward,
    addReward,
    editReward,
    resolveRequest,
    resolveQuestApproval,
    resolveBossApproval,
    resolveSpecialApproval,
    saveBossConfig,
    saveSpecialQuest,
    toggleSpecialQuest,
    addQuestTemplate,
    toggleQuestTemplate,
    resolveRankTrial,
    saveRankRequirement,
    saveRestDay,
    saveDailyCaps,
    applyShield,
  } = useAdmin();
  const { isPhone } = useResponsive();
  const [pin, setPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [panel, setPanel] = useState<AdminPanel>('overview');
  const [newTitle, setNewTitle] = useState('');
  const [newCost, setNewCost] = useState('40');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCost, setEditCost] = useState('');
  const [rejectingQuestId, setRejectingQuestId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectingRankTrialId, setRejectingRankTrialId] = useState<number | null>(null);
  const [rankRejectReason, setRankRejectReason] = useState('');
  const [rejectingBossId, setRejectingBossId] = useState<number | null>(null);
  const [bossRejectReason, setBossRejectReason] = useState('');
  const [rejectingSpecialId, setRejectingSpecialId] = useState<number | null>(null);
  const [specialRejectReason, setSpecialRejectReason] = useState('');
  const [editingRank, setEditingRank] = useState<Rank | null>(null);
  const [rankMinLevel, setRankMinLevel] = useState('');
  const [rankTrialType, setRankTrialType] = useState<RankTrialType>('reps');
  const [rankBenchmark, setRankBenchmark] = useState('');
  const [rankUnit, setRankUnit] = useState('');
  const [rankInstructions, setRankInstructions] = useState('');
  const [rankQuestTemplateId, setRankQuestTemplateId] = useState('');

  const [bossTitle, setBossTitle] = useState('');
  const [bossDescription, setBossDescription] = useState('');
  const [bossIcon, setBossIcon] = useState('');
  const [bossWeekStart, setBossWeekStart] = useState(startOfLocalWeek());
  const [bossXp, setBossXp] = useState('80');
  const [bossGold, setBossGold] = useState('25');
  const [bossRequiresApproval, setBossRequiresApproval] = useState(false);
  const [bossObjectiveTitle, setBossObjectiveTitle] = useState('');
  const [bossObjectiveType, setBossObjectiveType] =
    useState<BossObjectiveType>('custom');
  const [bossObjectiveTemplateId, setBossObjectiveTemplateId] = useState('');
  const [bossObjectiveBenchmark, setBossObjectiveBenchmark] = useState('');
  const [bossObjectiveUnit, setBossObjectiveUnit] = useState('');
  const [editingBossConfigId, setEditingBossConfigId] = useState<number | null>(null);

  const [specialTitle, setSpecialTitle] = useState('');
  const [specialDescription, setSpecialDescription] = useState('');
  const [specialStart, setSpecialStart] = useState('');
  const [specialEnd, setSpecialEnd] = useState('');
  const [specialXp, setSpecialXp] = useState('40');
  const [specialGold, setSpecialGold] = useState('10');
  const [specialProofType, setSpecialProofType] = useState<ProofType>('none');
  const [specialRequiresApproval, setSpecialRequiresApproval] = useState(false);
  const [specialMaxCompletions, setSpecialMaxCompletions] = useState('1');
  const [editingSpecialId, setEditingSpecialId] = useState<number | null>(null);

  const [questTitle, setQuestTitle] = useState('');
  const [questDescription, setQuestDescription] = useState('');
  const [questCategory, setQuestCategory] = useState<QuestCategory>('discipline');
  const [questTarget, setQuestTarget] = useState('1');
  const [questUnit, setQuestUnit] = useState('times');
  const [questTimerMinutes, setQuestTimerMinutes] = useState('');
  const [questProofType, setQuestProofType] = useState<ProofType>('none');
  const [questXp, setQuestXp] = useState<number>(ADMIN_QUEST_REWARD.defaultXp);
  const [questGold, setQuestGold] = useState<number>(ADMIN_QUEST_REWARD.defaultGold);
  const [capsDraft, setCapsDraft] = useState<{
    physical: string;
    minutes: string;
  } | null>(null);
  const capsPhysical =
    capsDraft?.physical ??
    String(dailyCaps?.maxPhysicalQuestsPerDay ?? WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.default);
  const capsMinutes =
    capsDraft?.minutes ??
    String(dailyCaps?.maxExerciseMinutesPerDay ?? WORKLOAD_LIMITS.maxExerciseMinutesPerDay.default);

  const startRankEdit = (req: RankRequirement) => {
    setEditingRank(req.toRank);
    setRankMinLevel(String(req.minLevel));
    setRankTrialType(req.trialType);
    setRankBenchmark(req.benchmarkValue != null ? String(req.benchmarkValue) : '');
    setRankUnit(req.benchmarkUnit);
    setRankInstructions(req.instructions);
    setRankQuestTemplateId(req.questTemplateId != null ? String(req.questTemplateId) : '');
  };

  const startEdit = (reward: Reward) => {
    setEditingId(reward.id);
    setEditTitle(reward.title);
    setEditCost(String(reward.goldCost));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditTitle('');
    setEditCost('');
  };

  return (
    <ScreenScaffold keyboardAware>
      <Text style={styles.heading}>[ ADMIN MODE ]</Text>
      <Text style={styles.subheading}>PIN-protected System control panel.</Text>

      {!unlocked && !needsPinChange && (
        <View style={styles.pinCard}>
          <Text style={styles.pinLabel}>ENTER ADMIN PIN</Text>
          <TextInput
            value={pin}
            onChangeText={setPin}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="••••"
            placeholderTextColor={SystemColors.textMuted}
            style={styles.pinInput}
            accessibilityLabel="Admin PIN"
            accessibilityHint="Enter the local parent PIN to unlock Admin"
            returnKeyType="done"
            editable={!pinBusy}
            onSubmitEditing={() => {
              if (pinBusy) return;
              setPinBusy(true);
              void unlock(pin).finally(() => setPinBusy(false));
            }}
          />
          {pinError && <Text style={styles.errorMsg}>{pinError}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Unlock Admin"
            disabled={pinBusy}
            style={({ pressed }) => [
              styles.primaryBtn,
              pinBusy && styles.btnDisabled,
              pressed && !pinBusy && styles.pressed,
            ]}
            onPress={() => {
              if (pinBusy) return;
              setPinBusy(true);
              void unlock(pin).finally(() => setPinBusy(false));
            }}>
            <Text style={styles.primaryBtnText}>
              {pinBusy ? 'CHECKING…' : 'UNLOCK SYSTEM'}
            </Text>
          </Pressable>
          <Text style={styles.hint}>
            Local parent gate only — not encrypted auth. The default PIN {DEFAULT_ADMIN_PIN} must be
            changed before Admin can be used.
          </Text>
        </View>
      )}

      {needsPinChange && (
        <View style={styles.pinCard}>
          <Text style={styles.pinLabel}>SET A NEW ADMIN PIN</Text>
          <Text style={styles.hint}>
            Default PIN {DEFAULT_ADMIN_PIN} was accepted. Choose a new 4–6 digit PIN before any Admin
            actions (including date review).
          </Text>
          <Text style={styles.hint}>New PIN</Text>
          <TextInput
            value={newPin}
            onChangeText={setNewPin}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="New PIN"
            placeholderTextColor={SystemColors.textMuted}
            style={styles.pinInput}
            editable={!pinBusy}
            accessibilityLabel="New Admin PIN"
          />
          <Text style={styles.hint}>Confirm new PIN</Text>
          <TextInput
            value={confirmNewPin}
            onChangeText={setConfirmNewPin}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={6}
            placeholder="Confirm PIN"
            placeholderTextColor={SystemColors.textMuted}
            style={styles.pinInput}
            editable={!pinBusy}
            accessibilityLabel="Confirm new Admin PIN"
          />
          {pinError && <Text style={styles.errorMsg}>{pinError}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Save new Admin PIN"
            disabled={pinBusy}
            style={({ pressed }) => [
              styles.primaryBtn,
              pinBusy && styles.btnDisabled,
              pressed && !pinBusy && styles.pressed,
            ]}
            onPress={() => {
              if (pinBusy) return;
              setPinBusy(true);
              void changeAdminPin(newPin, confirmNewPin)
                .then((result) => {
                  if (result.ok) {
                    setPin('');
                    setNewPin('');
                    setConfirmNewPin('');
                  }
                })
                .finally(() => setPinBusy(false));
            }}>
            <Text style={styles.primaryBtnText}>
              {pinBusy ? 'SAVING…' : 'SAVE NEW PIN & CONTINUE'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              lock();
              setNewPin('');
              setConfirmNewPin('');
              setPin('');
            }}
            hitSlop={8}>
            <Text style={styles.lockBtn}>CANCEL</Text>
          </Pressable>
        </View>
      )}

      {unlocked && (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.unlocked}>ACCESS GRANTED</Text>
            <Pressable
              onPress={lock}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Lock Admin">
              <Text style={styles.lockBtn}>LOCK</Text>
            </Pressable>
          </View>

          {freeze?.freezeReason ? (
            <Pressable onPress={() => setPanel('date')}>
              <FreezeBanner
                freezeReason={freeze.freezeReason}
                message={freeze.message}
                deviceDate={freeze.deviceDate}
                daysAffected={freeze.daysAffected}
              />
            </Pressable>
          ) : null}

          <View style={styles.goldBanner}>
            <Text style={styles.goldBannerLabel}>HUNTER GOLD</Text>
            <Text style={styles.goldBannerValue}>{hunterGold} G</Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.panelTabs}>
            {PANELS.map((item) => (
              <Pressable
                key={item.key}
                onPress={() => setPanel(item.key)}
                style={[styles.panelTab, panel === item.key && styles.panelTabActive]}>
                <Text
                  style={[styles.panelTabText, panel === item.key && styles.panelTabTextActive]}>
                  {isPhone ? item.short : item.label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          {loading && <ActivityIndicator color={SystemColors.glow} />}

          {rewardActionError ? (
            <Text style={styles.errorMsg}>[ REWARD ] {rewardActionError}</Text>
          ) : null}

          {!loading && panel === 'overview' && overview && (
            <View style={styles.grid}>
              <OverviewCard label="PENDING APPROVALS" value={String(overview.pendingApprovals)} />
              <OverviewCard label="ACTIVE REWARDS" value={String(overview.activeRewards)} />
              <OverviewCard label="QUEST TEMPLATES" value={String(overview.questTemplates)} />
              <OverviewCard
                label="WEEK COMPLETION"
                value={`${overview.weeklyCompletionRate}%`}
              />
              <OverviewCard label="HUNTER GOLD" value={String(overview.hunterGold)} />
              {freeze?.freezeReason ? (
                <OverviewCard
                  label="DATE FREEZE"
                  value={
                    freeze.freezeReason === 'gap_hold' ? 'GAP HOLD' : 'CLOCK ROLLBACK'
                  }
                />
              ) : null}
            </View>
          )}

          {!loading && panel === 'date' && (
            <DateReviewPanel
              freeze={freeze}
              gapPreview={gapPreview}
              busy={dateActionBusy}
              error={dateActionError}
              onResolveGap={resolveDateGap}
              onRecoverRollback={recoverDeviceDate}
            />
          )}

          {!loading && panel === 'quests' && (
            <View style={styles.list}>
              {safetyActionError ? (
                <Text style={styles.errorMsg}>[ SAFETY ] {safetyActionError}</Text>
              ) : null}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Create daily quest</Text>
                <Text style={styles.cardDesc}>
                  Pick XP and Gold in steps of {ADMIN_QUEST_REWARD.step} ({ADMIN_QUEST_REWARD.min}–
                  {ADMIN_QUEST_REWARD.max}). Active templates can appear on future daily boards.
                  {` ${SAFETY_COPY.bodyweightOnly}`}
                </Text>
                <TextInput
                  value={questTitle}
                  onChangeText={setQuestTitle}
                  placeholder="Quest title"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={questDescription}
                  onChangeText={setQuestDescription}
                  placeholder="Description"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <Text style={styles.hint}>Category</Text>
                <View style={styles.rowGap}>
                  {QUEST_CATEGORIES.map((category) => (
                    <Pressable
                      key={category}
                      style={[
                        styles.secondaryBtn,
                        questCategory === category && styles.weekdayChipActive,
                      ]}
                      onPress={() => setQuestCategory(category)}>
                      <Text style={styles.secondaryBtnText}>{category.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={questTarget}
                  onChangeText={setQuestTarget}
                  keyboardType="number-pad"
                  placeholder="Target value (e.g. 20)"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={questUnit}
                  onChangeText={setQuestUnit}
                  placeholder="Unit (reps, seconds, times…)"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={questTimerMinutes}
                  onChangeText={setQuestTimerMinutes}
                  keyboardType="number-pad"
                  placeholder="Optional timer minutes"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <Text style={styles.hint}>Proof type</Text>
                <View style={styles.rowGap}>
                  {PROOF_TYPES.map((type) => (
                    <Pressable
                      key={type}
                      style={[
                        styles.secondaryBtn,
                        questProofType === type && styles.weekdayChipActive,
                      ]}
                      onPress={() => setQuestProofType(type)}>
                      <Text style={styles.secondaryBtnText}>{type.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.hint}>
                  XP reward · {questXp} XP ({ADMIN_QUEST_REWARD.min}–{ADMIN_QUEST_REWARD.max}, ×
                  {ADMIN_QUEST_REWARD.step})
                </Text>
                <View style={styles.weekdayGrid}>
                  {QUEST_REWARD_OPTIONS.map((value) => (
                    <Pressable
                      key={`xp-${value}`}
                      onPress={() => setQuestXp(value)}
                      style={[
                        styles.weekdayChip,
                        questXp === value && styles.weekdayChipActive,
                      ]}>
                      <Text
                        style={[
                          styles.weekdayChipText,
                          questXp === value && styles.weekdayChipTextActive,
                        ]}>
                        {value}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.hint}>
                  Gold reward · {questGold} G ({ADMIN_QUEST_REWARD.min}–{ADMIN_QUEST_REWARD.max}, ×
                  {ADMIN_QUEST_REWARD.step})
                </Text>
                <View style={styles.weekdayGrid}>
                  {QUEST_REWARD_OPTIONS.map((value) => (
                    <Pressable
                      key={`gold-${value}`}
                      onPress={() => setQuestGold(value)}
                      style={[
                        styles.weekdayChip,
                        questGold === value && styles.weekdayChipActive,
                      ]}>
                      <Text
                        style={[
                          styles.weekdayChipText,
                          questGold === value && styles.weekdayChipTextActive,
                        ]}>
                        {value}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => {
                    const minutes = questTimerMinutes.trim();
                    const timerSeconds =
                      minutes === ''
                        ? null
                        : Number.isInteger(Number(minutes))
                          ? Number(minutes) * 60
                          : Number.NaN;
                    void addQuestTemplate({
                      title: questTitle,
                      description: questDescription,
                      category: questCategory,
                      xp: questXp,
                      gold: questGold,
                      targetValue: Number(questTarget),
                      unit: questUnit,
                      timerSeconds,
                      proofType: questProofType,
                    }).then((result) => {
                      if (result.ok) {
                        setQuestTitle('');
                        setQuestDescription('');
                        setQuestCategory('discipline');
                        setQuestTarget('1');
                        setQuestUnit('times');
                        setQuestTimerMinutes('');
                        setQuestProofType('none');
                        setQuestXp(ADMIN_QUEST_REWARD.defaultXp);
                        setQuestGold(ADMIN_QUEST_REWARD.defaultGold);
                      }
                    });
                  }}>
                  <Text style={styles.primaryBtnText}>CREATE QUEST</Text>
                </Pressable>
              </View>

              <Text style={styles.note}>
                Daily quest templates. Deactivate to stop new assignments — history stays intact.
              </Text>
              <Text style={styles.hint}>
                Catalogue: {BODYWEIGHT_EXERCISE_CATALOGUE.map((item) => item.label).join(' · ')}
              </Text>
              {templates.map((template) => (
                <View key={template.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>{template.title}</Text>
                    <Text style={styles.gold}>
                      {template.active ? 'ACTIVE' : 'INACTIVE'}
                    </Text>
                  </View>
                  <Text style={styles.cardMeta}>
                    {template.category.toUpperCase()} · {template.targetValue} {template.unit} · +
                    {template.xp} XP · +{template.gold} G · id {template.id}
                    {template.timerSeconds != null
                      ? ` · ~${Math.ceil(template.timerSeconds / 60)} min`
                      : ''}
                  </Text>
                  <Text style={styles.cardDesc}>{template.description}</Text>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      const nextActive = !template.active;
                      confirmAction(
                        nextActive ? 'Activate quest?' : 'Deactivate quest?',
                        nextActive
                          ? 'This template can appear in future daily boards.'
                          : 'Existing history stays. New days will not assign this quest.',
                        () => {
                          void toggleQuestTemplate(template.id, nextActive);
                        }
                      );
                    }}>
                    <Text style={styles.secondaryBtnText}>
                      {template.active ? 'DEACTIVATE' : 'ACTIVATE'}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          {!loading && panel === 'bosses' && (
            <View style={styles.list}>
              {bossActionError ? (
                <Text style={styles.errorMsg}>[ BOSS ] {bossActionError}</Text>
              ) : null}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  {editingBossConfigId != null ? 'Edit weekly boss' : 'Create weekly boss'}
                </Text>
                <Text style={styles.cardDesc}>
                  One config per local week. Objectives snapshot onto the hunter instance at
                  materialization — later edits do not rewrite in-progress progress rows. This
                  form configures one primary objective; the engine supports multiple if seeded
                  elsewhere.
                </Text>
                <TextInput
                  value={bossTitle}
                  onChangeText={setBossTitle}
                  placeholder="Boss title"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={bossDescription}
                  onChangeText={setBossDescription}
                  placeholder="Description"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={bossIcon}
                  onChangeText={setBossIcon}
                  placeholder="Optional icon/label"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={bossWeekStart}
                  onChangeText={setBossWeekStart}
                  placeholder="Week start YYYY-MM-DD"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={bossXp}
                  onChangeText={setBossXp}
                  keyboardType="number-pad"
                  placeholder="XP"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={bossGold}
                  onChangeText={setBossGold}
                  keyboardType="number-pad"
                  placeholder="Gold"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <Pressable
                  style={[
                    styles.secondaryBtn,
                    bossRequiresApproval && styles.weekdayChipActive,
                  ]}
                  onPress={() => setBossRequiresApproval((value) => !value)}>
                  <Text style={styles.secondaryBtnText}>
                    {bossRequiresApproval ? 'APPROVAL REQUIRED' : 'AUTO AWARD'}
                  </Text>
                </Pressable>
                <Text style={styles.note}>Primary objective</Text>
                <TextInput
                  value={bossObjectiveTitle}
                  onChangeText={setBossObjectiveTitle}
                  placeholder="Objective title"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <View style={styles.rowGap}>
                  {OBJECTIVE_TYPES.map((type) => (
                    <Pressable
                      key={type}
                      style={[
                        styles.secondaryBtn,
                        bossObjectiveType === type && styles.weekdayChipActive,
                      ]}
                      onPress={() => setBossObjectiveType(type)}>
                      <Text style={styles.secondaryBtnText}>{type.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
                {bossObjectiveType === 'quest_template' ? (
                  <TextInput
                    value={bossObjectiveTemplateId}
                    onChangeText={setBossObjectiveTemplateId}
                    keyboardType="number-pad"
                    placeholder="Quest template id"
                    placeholderTextColor={SystemColors.textMuted}
                    style={styles.fieldInput}
                  />
                ) : null}
                {bossObjectiveType === 'benchmark' ? (
                  <>
                    <TextInput
                      value={bossObjectiveBenchmark}
                      onChangeText={setBossObjectiveBenchmark}
                      keyboardType="decimal-pad"
                      placeholder="Benchmark value"
                      placeholderTextColor={SystemColors.textMuted}
                      style={styles.fieldInput}
                    />
                    <TextInput
                      value={bossObjectiveUnit}
                      onChangeText={setBossObjectiveUnit}
                      placeholder="Unit (reps, seconds…)"
                      placeholderTextColor={SystemColors.textMuted}
                      style={styles.fieldInput}
                    />
                  </>
                ) : null}
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => {
                    void saveBossConfig(
                      {
                        weekStart: bossWeekStart,
                        title: bossTitle,
                        description: bossDescription,
                        icon: bossIcon.trim() || null,
                        xp: Number(bossXp),
                        gold: Number(bossGold),
                        requiresApproval: bossRequiresApproval,
                        objectives: [
                          {
                            title: bossObjectiveTitle,
                            objectiveType: bossObjectiveType,
                            questTemplateId:
                              bossObjectiveType === 'quest_template'
                                ? Number(bossObjectiveTemplateId)
                                : null,
                            benchmarkValue:
                              bossObjectiveType === 'benchmark'
                                ? Number(bossObjectiveBenchmark)
                                : null,
                            benchmarkUnit: bossObjectiveUnit,
                            targetCount: 1,
                          },
                        ],
                      },
                      editingBossConfigId ?? undefined
                    ).then((result) => {
                      if (result.ok) {
                        setBossTitle('');
                        setBossDescription('');
                        setBossIcon('');
                        setBossWeekStart(startOfLocalWeek());
                        setBossXp('80');
                        setBossGold('25');
                        setBossRequiresApproval(false);
                        setBossObjectiveTitle('');
                        setBossObjectiveType('custom');
                        setBossObjectiveTemplateId('');
                        setBossObjectiveBenchmark('');
                        setBossObjectiveUnit('');
                        setEditingBossConfigId(null);
                      }
                    });
                  }}>
                  <Text style={styles.primaryBtnText}>
                    {editingBossConfigId != null ? 'SAVE BOSS' : 'CREATE BOSS'}
                  </Text>
                </Pressable>
              </View>

              {bossConfigs.map((config) => (
                <View key={config.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{config.title}</Text>
                  <Text style={styles.cardMeta}>
                    Week {config.weekStart} · +{config.xp} XP · +{config.gold} G ·{' '}
                    {config.active ? 'ACTIVE' : 'INACTIVE'}
                  </Text>
                  <Text style={styles.cardDesc}>
                    {config.objectives.length} objectives
                    {config.requiresApproval ? ' · Approval' : ''}
                  </Text>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setEditingBossConfigId(config.id);
                      setBossTitle(config.title);
                      setBossDescription(config.description);
                      setBossIcon(config.icon ?? '');
                      setBossWeekStart(config.weekStart);
                      setBossXp(String(config.xp));
                      setBossGold(String(config.gold));
                      setBossRequiresApproval(config.requiresApproval);
                      const first = config.objectives[0];
                      setBossObjectiveTitle(first?.title ?? '');
                      setBossObjectiveType(first?.objectiveType ?? 'custom');
                      setBossObjectiveTemplateId(
                        first?.questTemplateId != null ? String(first.questTemplateId) : ''
                      );
                      setBossObjectiveBenchmark(
                        first?.benchmarkValue != null ? String(first.benchmarkValue) : ''
                      );
                      setBossObjectiveUnit(first?.benchmarkUnit ?? '');
                    }}>
                    <Text style={styles.secondaryBtnText}>EDIT</Text>
                  </Pressable>
                </View>
              ))}

              <Text style={styles.note}>Completion history</Text>
              {bossHistory.length === 0 ? (
                <Text style={styles.hint}>[ No boss instances yet ]</Text>
              ) : (
                bossHistory.map((boss) => (
                  <View key={`hist-${boss.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{boss.title}</Text>
                    <Text style={styles.cardMeta}>
                      {boss.lifecycle.toUpperCase()} · {boss.objectivesCompleted}/
                      {boss.objectivesTotal} · rewards{' '}
                      {boss.rewardsClaimed ? 'claimed' : 'pending'}
                    </Text>
                  </View>
                ))
              )}
            </View>
          )}

          {!loading && panel === 'special' && (
            <View style={styles.list}>
              {specialActionError ? (
                <Text style={styles.errorMsg}>[ SPECIAL ] {specialActionError}</Text>
              ) : null}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  {editingSpecialId != null ? 'Edit special quest' : 'Create special quest'}
                </Text>
                <TextInput
                  value={specialTitle}
                  onChangeText={setSpecialTitle}
                  placeholder="Title"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialDescription}
                  onChangeText={setSpecialDescription}
                  placeholder="Description"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialStart}
                  onChangeText={setSpecialStart}
                  placeholder="Start YYYY-MM-DD (optional)"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialEnd}
                  onChangeText={setSpecialEnd}
                  placeholder="End YYYY-MM-DD (optional)"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialXp}
                  onChangeText={setSpecialXp}
                  keyboardType="number-pad"
                  placeholder="XP"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialGold}
                  onChangeText={setSpecialGold}
                  keyboardType="number-pad"
                  placeholder="Gold"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={specialMaxCompletions}
                  onChangeText={setSpecialMaxCompletions}
                  keyboardType="number-pad"
                  placeholder="Max completions"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <View style={styles.rowGap}>
                  {PROOF_TYPES.map((type) => (
                    <Pressable
                      key={type}
                      style={[
                        styles.secondaryBtn,
                        specialProofType === type && styles.weekdayChipActive,
                      ]}
                      onPress={() => setSpecialProofType(type)}>
                      <Text style={styles.secondaryBtnText}>{type.toUpperCase()}</Text>
                    </Pressable>
                  ))}
                </View>
                <Pressable
                  style={[
                    styles.secondaryBtn,
                    specialRequiresApproval && styles.weekdayChipActive,
                  ]}
                  onPress={() => setSpecialRequiresApproval((value) => !value)}>
                  <Text style={styles.secondaryBtnText}>
                    {specialRequiresApproval ? 'APPROVAL ON' : 'APPROVAL OFF'}
                  </Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => {
                    void saveSpecialQuest(
                      {
                        title: specialTitle,
                        description: specialDescription,
                        startDate: specialStart.trim() || null,
                        endDate: specialEnd.trim() || null,
                        xp: Number(specialXp),
                        gold: Number(specialGold),
                        proofType: specialProofType,
                        requiresApproval: specialRequiresApproval,
                        maxCompletions: Number(specialMaxCompletions),
                      },
                      editingSpecialId ?? undefined
                    ).then((result) => {
                      if (result.ok) {
                        setSpecialTitle('');
                        setSpecialDescription('');
                        setSpecialStart('');
                        setSpecialEnd('');
                        setSpecialXp('40');
                        setSpecialGold('10');
                        setSpecialProofType('none');
                        setSpecialRequiresApproval(false);
                        setSpecialMaxCompletions('1');
                        setEditingSpecialId(null);
                      }
                    });
                  }}>
                  <Text style={styles.primaryBtnText}>
                    {editingSpecialId != null ? 'SAVE SPECIAL' : 'CREATE SPECIAL'}
                  </Text>
                </Pressable>
              </View>

              {specialQuests.map((quest) => (
                <View key={quest.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardTitle}>{quest.title}</Text>
                    <Text style={styles.gold}>{quest.uiState.toUpperCase()}</Text>
                  </View>
                  <Text style={styles.cardMeta}>
                    +{quest.xp} XP · +{quest.gold} G · {quest.completionCount}/
                    {quest.maxCompletions}
                    {quest.endDate ? ` · ends ${quest.endDate}` : ''}
                  </Text>
                  <View style={styles.rowGap}>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() => {
                        setEditingSpecialId(quest.id);
                        setSpecialTitle(quest.title);
                        setSpecialDescription(quest.description);
                        setSpecialStart(quest.startDate ?? '');
                        setSpecialEnd(quest.endDate ?? '');
                        setSpecialXp(String(quest.xp));
                        setSpecialGold(String(quest.gold));
                        setSpecialProofType(quest.proofType);
                        setSpecialRequiresApproval(quest.requiresApproval);
                        setSpecialMaxCompletions(String(quest.maxCompletions));
                      }}>
                      <Text style={styles.secondaryBtnText}>EDIT</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() => {
                        const nextActive = !quest.active;
                        confirmAction(
                          nextActive ? 'Activate special?' : 'Deactivate special?',
                          nextActive
                            ? 'Hunters may start new attempts while available.'
                            : 'Existing attempts and rewards stay. New starts are blocked.',
                          () => {
                            void toggleSpecialQuest(quest.id, nextActive);
                          }
                        );
                      }}>
                      <Text style={styles.secondaryBtnText}>
                        {quest.active ? 'DEACTIVATE' : 'ACTIVATE'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ))}

              <Text style={styles.note}>Attempt history</Text>
              {specialAttempts.length === 0 ? (
                <Text style={styles.hint}>[ No special attempts yet ]</Text>
              ) : (
                specialAttempts.slice(0, 12).map((attempt) => (
                  <View key={`sa-${attempt.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{attempt.title}</Text>
                    <Text style={styles.cardMeta}>
                      {attempt.status.toUpperCase()} · rewards{' '}
                      {attempt.rewardsClaimed ? 'claimed' : 'pending'}
                    </Text>
                  </View>
                ))
              )}
            </View>
          )}

          {!loading && panel === 'rewards' && (
            <View style={styles.list}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Create reward</Text>
                <Text style={styles.cardDesc}>
                  Title and positive Gold cost. Existing requests keep their snapshotted price.
                </Text>
                <TextInput
                  value={newTitle}
                  onChangeText={setNewTitle}
                  placeholder="Reward title"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <TextInput
                  value={newCost}
                  onChangeText={setNewCost}
                  keyboardType="number-pad"
                  placeholder="Gold cost"
                  placeholderTextColor={SystemColors.textMuted}
                  style={styles.fieldInput}
                />
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => {
                    void addReward({
                      title: newTitle,
                      goldCost: Number(newCost),
                    }).then((result) => {
                      if (result.ok) {
                        setNewTitle('');
                        setNewCost('40');
                      }
                    });
                  }}>
                  <Text style={styles.primaryBtnText}>ADD REWARD</Text>
                </Pressable>
              </View>

              {rewards.map((reward) => (
                <View key={reward.id} style={styles.card}>
                  {editingId === reward.id ? (
                    <>
                      <TextInput
                        value={editTitle}
                        onChangeText={setEditTitle}
                        style={styles.fieldInput}
                      />
                      <TextInput
                        value={editCost}
                        onChangeText={setEditCost}
                        keyboardType="number-pad"
                        style={styles.fieldInput}
                      />
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void editReward(reward.id, {
                              title: editTitle,
                              goldCost: Number(editCost),
                              active: reward.active,
                            }).then((result) => {
                              if (result.ok) {
                                cancelEdit();
                              }
                            });
                          }}>
                          <Text style={styles.primaryBtnText}>SAVE</Text>
                        </Pressable>
                        <Pressable style={styles.rejectBtn} onPress={cancelEdit}>
                          <Text style={styles.rejectText}>CANCEL</Text>
                        </Pressable>
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>{reward.title}</Text>
                        <Text style={styles.gold}>{reward.goldCost} G</Text>
                      </View>
                      <Text style={styles.cardMeta}>
                        {reward.active ? 'ACTIVE' : 'INACTIVE'}
                      </Text>
                      <View style={styles.rowGap}>
                        <Pressable style={styles.secondaryBtn} onPress={() => startEdit(reward)}>
                          <Text style={styles.secondaryBtnText}>EDIT</Text>
                        </Pressable>
                        <Pressable
                          style={styles.secondaryBtn}
                          onPress={() => {
                            const nextActive = !reward.active;
                            confirmAction(
                              nextActive ? 'Enable reward?' : 'Disable reward?',
                              nextActive
                                ? 'Hunters can request this reward again.'
                                : 'Pending requests keep snapshotted costs. History is preserved.',
                              () => {
                                void toggleReward(reward.id, nextActive);
                              }
                            );
                          }}>
                          <Text style={styles.secondaryBtnText}>
                            {reward.active ? 'DISABLE' : 'ENABLE'}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              ))}
            </View>
          )}

          {!loading && panel === 'approvals' && (
            <View style={styles.list}>
              {rewardActionError ? (
                <Text style={styles.errorMsg}>[ REWARD ] {rewardActionError}</Text>
              ) : null}
              <Text style={styles.note}>
                Hunter Gold: {hunterGold} G. Reward approvals spend snapshotted cost only when
                balance is enough.
              </Text>

              <Text style={styles.note}>Quest proof approvals</Text>
              {questApprovals.length === 0 ? (
                <Text style={styles.hint}>[ No quests awaiting approval ]</Text>
              ) : (
                questApprovals.map((item) => (
                  <View key={`quest-${item.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.cardMeta}>
                      {item.category.toUpperCase()} · +{item.xp} XP · +{item.gold} G ·{' '}
                      {item.proofType.toUpperCase()}
                    </Text>
                    <Text style={styles.cardDesc}>
                      {formatSubmittedAt(item.submittedAt, item.date)}
                    </Text>
                    <ProofPreview
                      proofType={item.proofType}
                      proofUri={item.proofUri}
                      compact
                    />
                    {rejectingQuestId === item.id ? (
                      <View style={styles.rejectConfirm}>
                        <Text style={styles.cardDesc}>
                          Reject this proof? The hunter can try again.
                        </Text>
                        <TextInput
                          value={rejectReason}
                          onChangeText={setRejectReason}
                          placeholder="Optional reason"
                          placeholderTextColor={SystemColors.textMuted}
                          style={styles.fieldInput}
                        />
                        <View style={styles.rowGap}>
                          <Pressable
                            style={styles.rejectBtn}
                            onPress={() => {
                              void resolveQuestApproval(item.id, 'rejected', {
                                reason: rejectReason,
                              }).then((result) => {
                                if (result.ok) {
                                  setRejectingQuestId(null);
                                  setRejectReason('');
                                }
                              });
                            }}>
                            <Text style={styles.rejectText}>CONFIRM REJECT</Text>
                          </Pressable>
                          <Pressable
                            style={styles.secondaryBtn}
                            onPress={() => {
                              setRejectingQuestId(null);
                              setRejectReason('');
                            }}>
                            <Text style={styles.secondaryBtnText}>CANCEL</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void resolveQuestApproval(item.id, 'approved');
                          }}>
                          <Text style={styles.primaryBtnText}>APPROVE</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => {
                            setRejectingQuestId(item.id);
                            setRejectReason('');
                          }}>
                          <Text style={styles.rejectText}>REJECT</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))
              )}

              <Text style={[styles.note, { marginTop: Spacing.two }]}>Boss approvals</Text>
              {bossApprovals.length === 0 ? (
                <Text style={styles.hint}>[ No bosses awaiting approval ]</Text>
              ) : (
                bossApprovals.map((item) => (
                  <View key={`boss-${item.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.cardMeta}>
                      Week {item.weekStart} · +{item.xp} XP · +{item.gold} G
                    </Text>
                    {rejectingBossId === item.id ? (
                      <View style={styles.rejectConfirm}>
                        <TextInput
                          value={bossRejectReason}
                          onChangeText={setBossRejectReason}
                          placeholder="Optional reason"
                          placeholderTextColor={SystemColors.textMuted}
                          style={styles.fieldInput}
                        />
                        <View style={styles.rowGap}>
                          <Pressable
                            style={styles.rejectBtn}
                            onPress={() => {
                              void resolveBossApproval(item.id, 'rejected', bossRejectReason).then(
                                (result) => {
                                  if (result.ok) {
                                    setRejectingBossId(null);
                                    setBossRejectReason('');
                                  }
                                }
                              );
                            }}>
                            <Text style={styles.rejectText}>CONFIRM REJECT</Text>
                          </Pressable>
                          <Pressable
                            style={styles.secondaryBtn}
                            onPress={() => {
                              setRejectingBossId(null);
                              setBossRejectReason('');
                            }}>
                            <Text style={styles.secondaryBtnText}>CANCEL</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void resolveBossApproval(item.id, 'approved');
                          }}>
                          <Text style={styles.primaryBtnText}>APPROVE BOSS</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => {
                            setRejectingBossId(item.id);
                            setBossRejectReason('');
                          }}>
                          <Text style={styles.rejectText}>REJECT</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))
              )}

              <Text style={[styles.note, { marginTop: Spacing.two }]}>Special quest approvals</Text>
              {specialApprovals.length === 0 ? (
                <Text style={styles.hint}>[ No specials awaiting approval ]</Text>
              ) : (
                specialApprovals.map((item) => (
                  <View key={`special-${item.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.cardMeta}>
                      +{item.xp} XP · +{item.gold} G · {item.proofType.toUpperCase()}
                    </Text>
                    <ProofPreview
                      proofType={item.proofType}
                      proofUri={item.proofUri}
                      compact
                    />
                    {rejectingSpecialId === item.id ? (
                      <View style={styles.rejectConfirm}>
                        <TextInput
                          value={specialRejectReason}
                          onChangeText={setSpecialRejectReason}
                          placeholder="Optional reason"
                          placeholderTextColor={SystemColors.textMuted}
                          style={styles.fieldInput}
                        />
                        <View style={styles.rowGap}>
                          <Pressable
                            style={styles.rejectBtn}
                            onPress={() => {
                              void resolveSpecialApproval(
                                item.id,
                                'rejected',
                                specialRejectReason
                              ).then((result) => {
                                if (result.ok) {
                                  setRejectingSpecialId(null);
                                  setSpecialRejectReason('');
                                }
                              });
                            }}>
                            <Text style={styles.rejectText}>CONFIRM REJECT</Text>
                          </Pressable>
                          <Pressable
                            style={styles.secondaryBtn}
                            onPress={() => {
                              setRejectingSpecialId(null);
                              setSpecialRejectReason('');
                            }}>
                            <Text style={styles.secondaryBtnText}>CANCEL</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void resolveSpecialApproval(item.id, 'approved');
                          }}>
                          <Text style={styles.primaryBtnText}>APPROVE</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => {
                            setRejectingSpecialId(item.id);
                            setSpecialRejectReason('');
                          }}>
                          <Text style={styles.rejectText}>REJECT</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))
              )}

              <Text style={[styles.note, { marginTop: Spacing.two }]}>Rank trials</Text>
              {rankTrials.length === 0 ? (
                <Text style={styles.hint}>[ No rank trials awaiting approval ]</Text>
              ) : (
                rankTrials.map((trial) => (
                  <View key={`rank-trial-${trial.id}`} style={styles.card}>
                    <Text style={styles.cardTitle}>
                      Rank {trial.fromRank} → {trial.toRank}
                    </Text>
                    <Text style={styles.cardMeta}>
                      Submitted {new Date(trial.submittedAt).toLocaleString()}
                    </Text>
                    {trial.requirementTrialType ? (
                      <Text style={styles.cardMeta}>
                        Snapshotted trial: {trial.requirementTrialType.toUpperCase()}
                        {trial.requirementBenchmarkValue != null
                          ? ` · ${trial.requirementBenchmarkValue}${
                              trial.requirementBenchmarkUnit
                                ? ` ${trial.requirementBenchmarkUnit}`
                                : ''
                            }`
                          : ''}
                        {trial.requirementMinLevel != null
                          ? ` · LV ${trial.requirementMinLevel}+`
                          : ''}
                      </Text>
                    ) : null}
                    {trial.requirementInstructions ? (
                      <Text style={styles.cardDesc}>{trial.requirementInstructions}</Text>
                    ) : null}
                    {trial.note ? <Text style={styles.cardDesc}>Note: {trial.note}</Text> : null}
                    {trial.resultValue != null ? (
                      <Text style={styles.cardDesc}>Result: {trial.resultValue}</Text>
                    ) : null}
                    {rejectingRankTrialId === trial.id ? (
                      <View style={styles.rejectConfirm}>
                        <Text style={styles.cardDesc}>Reject this rank trial?</Text>
                        <TextInput
                          value={rankRejectReason}
                          onChangeText={setRankRejectReason}
                          placeholder="Optional reason"
                          placeholderTextColor={SystemColors.textMuted}
                          style={styles.fieldInput}
                        />
                        <View style={styles.rowGap}>
                          <Pressable
                            style={styles.rejectBtn}
                            onPress={() => {
                              void resolveRankTrial(trial.id, 'rejected', rankRejectReason).then(
                                (result) => {
                                  if (result.ok) {
                                    setRejectingRankTrialId(null);
                                    setRankRejectReason('');
                                  }
                                }
                              );
                            }}>
                            <Text style={styles.rejectText}>CONFIRM REJECT</Text>
                          </Pressable>
                          <Pressable
                            style={styles.secondaryBtn}
                            onPress={() => {
                              setRejectingRankTrialId(null);
                              setRankRejectReason('');
                            }}>
                            <Text style={styles.secondaryBtnText}>CANCEL</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void resolveRankTrial(trial.id, 'approved');
                          }}>
                          <Text style={styles.primaryBtnText}>APPROVE RANK</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => {
                            setRejectingRankTrialId(trial.id);
                            setRankRejectReason('');
                          }}>
                          <Text style={styles.rejectText}>REJECT</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ))
              )}

              <Text style={[styles.note, { marginTop: Spacing.two }]}>Reward requests</Text>
              {requests.filter((item) => item.status === 'requested').length === 0 ? (
                <Text style={styles.hint}>[ No pending reward requests ]</Text>
              ) : (
                requests
                  .filter((item) => item.status === 'requested')
                  .map((item) => (
                    <View key={`reward-${item.id}`} style={styles.card}>
                      <Text style={styles.cardTitle}>{item.rewardTitle}</Text>
                      <Text style={styles.cardMeta}>
                        {item.goldCost} G (snapshot) · {item.createdAt.slice(0, 10)}
                      </Text>
                      {hunterGold < item.goldCost ? (
                        <Text style={styles.warnMsg}>
                          Insufficient Gold ({hunterGold} / {item.goldCost}) — approval will be
                          refused
                        </Text>
                      ) : null}
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void resolveRequest(item.id, 'approved');
                          }}>
                          <Text style={styles.primaryBtnText}>APPROVE</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => {
                            void resolveRequest(item.id, 'rejected');
                          }}>
                          <Text style={styles.rejectText}>REJECT</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
              )}
            </View>
          )}

          {!loading && panel === 'ranks' && (
            <View style={styles.list}>
              {rankActionError ? (
                <Text style={styles.errorMsg}>[ RANK ] {rankActionError}</Text>
              ) : null}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Hunter rank status</Text>
                {rankProgress ? (
                  <>
                    <Text style={styles.cardMeta}>
                      Current rank {rankProgress.currentRank} · LV. {rankProgress.level}
                    </Text>
                    <Text style={styles.cardDesc}>
                      Next: {rankProgress.nextRank ?? 'MAX'} · Trial:{' '}
                      {rankProgress.trialUiStatus.toUpperCase()}
                      {rankProgress.nextRequirement
                        ? ` · needs LV. ${rankProgress.nextRequirement.minLevel}`
                        : ''}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.hint}>Rank progress unavailable.</Text>
                )}
              </View>

              <Text style={styles.note}>
                Configure benchmarks carefully. Keep targets bodyweight and age-appropriate. Rank
                never auto-advances from level-ups.
              </Text>

              {rankRequirements.map((req) => (
                <View key={req.toRank} style={styles.card}>
                  {editingRank === req.toRank ? (
                    <>
                      <Text style={styles.cardTitle}>Edit Rank → {req.toRank}</Text>
                      <TextInput
                        value={rankMinLevel}
                        onChangeText={setRankMinLevel}
                        keyboardType="number-pad"
                        placeholder="Min level"
                        placeholderTextColor={SystemColors.textMuted}
                        style={styles.fieldInput}
                      />
                      <View style={styles.weekdayGrid}>
                        {TRIAL_TYPES.map((type) => (
                          <Pressable
                            key={type}
                            onPress={() => setRankTrialType(type)}
                            style={[
                              styles.weekdayChip,
                              rankTrialType === type && styles.weekdayChipActive,
                            ]}>
                            <Text
                              style={[
                                styles.weekdayChipText,
                                rankTrialType === type && styles.weekdayChipTextActive,
                              ]}>
                              {type.toUpperCase()}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                      {(rankTrialType === 'reps' || rankTrialType === 'duration') && (
                        <>
                          <TextInput
                            value={rankBenchmark}
                            onChangeText={setRankBenchmark}
                            keyboardType="number-pad"
                            placeholder={rankTrialType === 'reps' ? 'Reps' : 'Seconds'}
                            placeholderTextColor={SystemColors.textMuted}
                            style={styles.fieldInput}
                          />
                          <TextInput
                            value={rankUnit}
                            onChangeText={setRankUnit}
                            placeholder={rankTrialType === 'reps' ? 'Unit (push-ups)' : 'seconds'}
                            placeholderTextColor={SystemColors.textMuted}
                            style={styles.fieldInput}
                          />
                        </>
                      )}
                      {rankTrialType === 'quest' && (
                        <TextInput
                          value={rankQuestTemplateId}
                          onChangeText={setRankQuestTemplateId}
                          keyboardType="number-pad"
                          placeholder="Quest template id"
                          placeholderTextColor={SystemColors.textMuted}
                          style={styles.fieldInput}
                        />
                      )}
                      <TextInput
                        value={rankInstructions}
                        onChangeText={setRankInstructions}
                        multiline
                        maxLength={500}
                        placeholder="Trial instructions"
                        placeholderTextColor={SystemColors.textMuted}
                        style={[styles.fieldInput, { minHeight: 80 }]}
                      />
                      <Text style={styles.hint}>
                        Soft caps: reps 1–50, duration 5–180s. Saving invalid values is refused.
                        Editing invalidates pending trials for this rank.
                      </Text>
                      <View style={styles.rowGap}>
                        <Pressable
                          style={styles.approveBtn}
                          onPress={() => {
                            void saveRankRequirement(req.toRank, {
                              minLevel: Number(rankMinLevel),
                              trialType: rankTrialType,
                              benchmarkValue:
                                rankBenchmark.trim() === '' ? null : Number(rankBenchmark),
                              benchmarkUnit: rankUnit,
                              instructions: rankInstructions,
                              questTemplateId:
                                rankQuestTemplateId.trim() === ''
                                  ? null
                                  : Number(rankQuestTemplateId),
                              active: req.active,
                            }).then((result) => {
                              if (result.ok) {
                                setEditingRank(null);
                              }
                            });
                          }}>
                          <Text style={styles.primaryBtnText}>SAVE</Text>
                        </Pressable>
                        <Pressable
                          style={styles.rejectBtn}
                          onPress={() => setEditingRank(null)}>
                          <Text style={styles.rejectText}>CANCEL</Text>
                        </Pressable>
                      </View>
                    </>
                  ) : (
                    <>
                      <View style={styles.rowBetween}>
                        <Text style={styles.cardTitle}>→ Rank {req.toRank}</Text>
                        <Text style={styles.gold}>LV {req.minLevel}+</Text>
                      </View>
                      <Text style={styles.cardMeta}>
                        {req.trialType.toUpperCase()}
                        {req.benchmarkValue != null
                          ? ` · ${req.benchmarkValue} ${req.benchmarkUnit}`.trim()
                          : ''}
                        {req.active ? '' : ' · INACTIVE'}
                      </Text>
                      <Text style={styles.cardDesc}>{req.instructions}</Text>
                      <Pressable style={styles.secondaryBtn} onPress={() => startRankEdit(req)}>
                        <Text style={styles.secondaryBtnText}>EDIT TRIAL</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              ))}
            </View>
          )}

          {!loading && panel === 'settings' && (
            <View style={styles.list}>
              {safetyActionError ? (
                <Text style={styles.errorMsg}>[ SAFETY ] {safetyActionError}</Text>
              ) : null}

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Weekly Rest Day</Text>
                <Text style={styles.cardDesc}>{SAFETY_COPY.restDayAdmin}</Text>
                <View style={styles.weekdayGrid}>
                  {ISO_WEEKDAYS.map((day) => (
                    <Pressable
                      key={day.value}
                      onPress={() => {
                        if (day.value === restDay) return;
                        confirmAction(
                          'Change rest day?',
                          `Switch weekly recovery day to ${day.label}. Historical outcomes are not rewritten.`,
                          () => {
                            void saveRestDay(day.value);
                          }
                        );
                      }}
                      style={[
                        styles.weekdayChip,
                        restDay === day.value && styles.weekdayChipActive,
                      ]}>
                      <Text
                        style={[
                          styles.weekdayChipText,
                          restDay === day.value && styles.weekdayChipTextActive,
                        ]}>
                        {isPhone ? day.short : day.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Daily workload limits</Text>
                <Text style={styles.cardDesc}>
                  App safeguards for physical load — not medical advice. Engine enforces these
                  when assigning daily quests.
                </Text>
                <Text style={styles.hint}>
                  Physical quests/day ({WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.min}–
                  {WORKLOAD_LIMITS.maxPhysicalQuestsPerDay.max})
                </Text>
                <TextInput
                  value={capsPhysical}
                  onChangeText={(text) =>
                    setCapsDraft({ physical: text, minutes: capsMinutes })
                  }
                  keyboardType="number-pad"
                  style={styles.fieldInput}
                />
                <Text style={styles.hint}>
                  Estimated exercise minutes/day ({WORKLOAD_LIMITS.maxExerciseMinutesPerDay.min}–
                  {WORKLOAD_LIMITS.maxExerciseMinutesPerDay.max})
                </Text>
                <TextInput
                  value={capsMinutes}
                  onChangeText={(text) =>
                    setCapsDraft({ physical: capsPhysical, minutes: text })
                  }
                  keyboardType="number-pad"
                  style={styles.fieldInput}
                />
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => {
                    void (async () => {
                      const result = await saveDailyCaps({
                        maxPhysicalQuestsPerDay: Number(capsPhysical),
                        maxExerciseMinutesPerDay: Number(capsMinutes),
                      });
                      if (result.ok) {
                        setCapsDraft(null);
                      }
                    })();
                  }}>
                  <Text style={styles.primaryBtnText}>SAVE WORKLOAD CAPS</Text>
                </Pressable>
                <Text style={styles.hint}>{SAFETY_COPY.disclaimer}</Text>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Streak Shields</Text>
                <Text style={styles.cardDesc}>
                  Apply one shield to a failed date. Protected failures neither reset nor
                  grow the streak.
                </Text>
                <Text style={styles.hint}>Available shields: {shields}</Text>
                {failedDates.length === 0 ? (
                  <Text style={styles.hint}>No failed dates awaiting a shield.</Text>
                ) : (
                  failedDates.map((date) => (
                    <View key={date} style={styles.shieldRow}>
                      <Text style={styles.cardTitle}>{date}</Text>
                      <Pressable
                        style={[styles.primaryBtn, shields <= 0 && styles.primaryBtnDisabled]}
                        disabled={shields <= 0}
                        onPress={() => {
                          confirmAction(
                            'Apply streak shield?',
                            `Protect ${date} without rewriting other history.`,
                            () => {
                              void applyShield(date);
                            }
                          );
                        }}>
                        <Text style={styles.primaryBtnText}>APPLY SHIELD</Text>
                      </Pressable>
                    </View>
                  ))
                )}
              </View>
            </View>
          )}
        </>
      )}
    </ScreenScaffold>
  );
}

function OverviewCard({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.overviewCard}>
      <Text style={styles.overviewLabel}>{label}</Text>
      <Text style={styles.overviewValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  subheading: { color: SystemColors.textSecondary, fontSize: 15, lineHeight: 22 },
  pinCard: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 16,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  pinLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 2,
  },
  pinInput: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    minHeight: 52,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 24,
    letterSpacing: 8,
    textAlign: 'center',
    backgroundColor: SystemColors.panelElevated,
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 14,
    backgroundColor: SystemColors.panelElevated,
  },
  goldBanner: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.gold,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  goldBannerLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  goldBannerValue: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 16,
    fontWeight: '800',
  },
  btnDisabled: {
    opacity: 0.45,
  },
  primaryBtn: {
    backgroundColor: SystemColors.glow,
    borderRadius: 10,
    minHeight: 48,
    paddingVertical: 14,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.4,
  },
  primaryBtnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontWeight: '800',
    letterSpacing: 1,
  },
  weekdayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  weekdayChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: SystemColors.border,
    backgroundColor: SystemColors.panelElevated,
  },
  weekdayChipActive: {
    borderColor: SystemColors.glow,
    backgroundColor: SystemColors.glowSoft,
  },
  weekdayChipText: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
  weekdayChipTextActive: {
    color: SystemColors.glow,
  },
  shieldRow: {
    gap: 8,
    paddingTop: 4,
  },
  hint: { color: SystemColors.textMuted, fontFamily: Fonts.mono, fontSize: 11 },
  errorMsg: { color: SystemColors.danger, fontFamily: Fonts.mono, fontSize: 12 },
  warnMsg: { color: SystemColors.danger, fontFamily: Fonts.mono, fontSize: 11, lineHeight: 16 },
  toolbar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  unlocked: {
    color: SystemColors.success,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  lockBtn: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  panelTabs: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 2,
  },
  panelTab: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  panelTabActive: { backgroundColor: SystemColors.glowSoft, borderColor: SystemColors.glow },
  panelTabText: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  panelTabTextActive: { color: SystemColors.glow },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  overviewCard: {
    width: '47%',
    flexGrow: 1,
    minWidth: 140,
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 6,
  },
  overviewLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 1,
  },
  overviewValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 22,
    fontWeight: '700',
  },
  list: { gap: Spacing.two },
  note: { color: SystemColors.textSecondary, fontSize: 13, marginBottom: 4, lineHeight: 18 },
  card: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 8,
  },
  cardTitle: { color: SystemColors.text, fontSize: 16, fontWeight: '600' },
  cardMeta: { color: SystemColors.textMuted, fontFamily: Fonts.mono, fontSize: 11 },
  cardDesc: { color: SystemColors.textSecondary, fontSize: 13, lineHeight: 18 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  gold: { color: SystemColors.gold, fontFamily: Fonts.mono, fontWeight: '700' },
  secondaryBtn: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: SystemColors.glow,
    borderRadius: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
  rowGap: { flexDirection: 'row', gap: 8 },
  rejectConfirm: {
    gap: 8,
    paddingTop: 4,
  },
  approveBtn: {
    flex: 1,
    backgroundColor: SystemColors.glow,
    borderRadius: 8,
    minHeight: 44,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: SystemColors.danger,
    borderRadius: 8,
    minHeight: 44,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectText: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontWeight: '700',
    letterSpacing: 1,
  },
  pressed: { opacity: 0.85 },
});

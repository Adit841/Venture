import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { ISO_WEEKDAYS } from '@/constants/weekdays';
import { useAdmin } from '@/hooks/use-admin';
import { useResponsive } from '@/hooks/use-responsive';
import type { AdminPanel, Reward } from '@/types/hunter';

const PANELS: { key: AdminPanel; label: string; short: string }[] = [
  { key: 'overview', label: 'OVERVIEW', short: 'HOME' },
  { key: 'quests', label: 'QUESTS', short: 'QUESTS' },
  { key: 'rewards', label: 'REWARDS', short: 'REWARDS' },
  { key: 'approvals', label: 'APPROVALS', short: 'APPROVE' },
  { key: 'settings', label: 'SETTINGS', short: 'SETTINGS' },
];

export default function AdminScreen() {
  const {
    unlocked,
    pinError,
    overview,
    templates,
    rewards,
    requests,
    questApprovals,
    restDay,
    shields,
    failedDates,
    hunterGold,
    loading,
    rewardActionError,
    unlock,
    lock,
    toggleReward,
    addReward,
    editReward,
    resolveRequest,
    resolveQuestApproval,
    saveRestDay,
    applyShield,
  } = useAdmin();
  const { isPhone } = useResponsive();
  const [pin, setPin] = useState('');
  const [panel, setPanel] = useState<AdminPanel>('overview');
  const [newTitle, setNewTitle] = useState('');
  const [newCost, setNewCost] = useState('40');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCost, setEditCost] = useState('');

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
    <ScreenScaffold>
      <Text style={styles.heading}>[ ADMIN MODE ]</Text>
      <Text style={styles.subheading}>PIN-protected System control panel.</Text>

      {!unlocked && (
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
          />
          {pinError && <Text style={styles.errorMsg}>{pinError}</Text>}
          <Pressable
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
            onPress={() => unlock(pin)}>
            <Text style={styles.primaryBtnText}>UNLOCK SYSTEM</Text>
          </Pressable>
          <Text style={styles.hint}>Demo PIN for UI shell: 1234</Text>
        </View>
      )}

      {unlocked && (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.unlocked}>ACCESS GRANTED</Text>
            <Pressable onPress={lock} hitSlop={8}>
              <Text style={styles.lockBtn}>LOCK</Text>
            </Pressable>
          </View>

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
            </View>
          )}

          {!loading && panel === 'quests' && (
            <View style={styles.list}>
              <Text style={styles.note}>
                Quest create/edit/delete UI shell — templates listed below.
              </Text>
              {templates.map((template) => (
                <View key={template.id} style={styles.card}>
                  <Text style={styles.cardTitle}>{template.title}</Text>
                  <Text style={styles.cardMeta}>
                    {template.category.toUpperCase()} · {template.targetValue} {template.unit} · +
                    {template.xp} XP
                  </Text>
                  <Text style={styles.cardDesc}>{template.description}</Text>
                </View>
              ))}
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
                            void toggleReward(reward.id, !reward.active);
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
                      {item.date}
                    </Text>
                    {item.proofUri ? (
                      <Text style={styles.cardDesc}>Proof: {item.proofUri}</Text>
                    ) : null}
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
                          void resolveQuestApproval(item.id, 'rejected');
                        }}>
                        <Text style={styles.rejectText}>REJECT</Text>
                      </Pressable>
                    </View>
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

          {!loading && panel === 'settings' && (
            <View style={styles.list}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Weekly Rest Day</Text>
                <Text style={styles.cardDesc}>
                  No daily quests are generated on this weekday. Rest days are neutral for
                  streaks.
                </Text>
                <View style={styles.weekdayGrid}>
                  {ISO_WEEKDAYS.map((day) => (
                    <Pressable
                      key={day.value}
                      onPress={() => saveRestDay(day.value)}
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
                        onPress={() => applyShield(date)}>
                        <Text style={styles.primaryBtnText}>APPLY SHIELD</Text>
                      </Pressable>
                    </View>
                  ))
                )}
              </View>

              <Text style={styles.hint}>Notifications and daily caps stay in a later chunk.</Text>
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

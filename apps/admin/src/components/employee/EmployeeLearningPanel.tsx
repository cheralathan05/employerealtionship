'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  SelectInput,
} from '@/components/ui/primitives';
import { apiFetch, ApiError } from '@/lib/api';

const QUICK_SKILLS = [
  'Java',
  'Python',
  'React',
  'JavaScript',
  'Node.js',
  'TypeScript',
  'SQL',
  'Docker',
];

export interface EmployeeLearningItem {
  id: string;
  skillName: string;
  level: number;
  progress: number;
  startDate: string;
  goal: string | null;
  description: string | null;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  createdAt: string;
  updatedAt: string;
}

interface MyLearningResponse {
  summary: {
    totalSkills: number;
    completed: number;
    inProgress: number;
    notStarted: number;
    avgProgress: number;
  };
  items: EmployeeLearningItem[];
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function statusLabel(status: string): string {
  if (status === 'COMPLETED') return 'Completed';
  if (status === 'IN_PROGRESS') return 'In Progress';
  return 'Not Started';
}

function statusTone(status: string): 'emerald' | 'cyan' | 'neutral' {
  if (status === 'COMPLETED') return 'emerald';
  if (status === 'IN_PROGRESS') return 'cyan';
  return 'neutral';
}

function formatDate(d: string): string {
  const dt = new Date(`${d.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function EmployeeLearningPanel() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeLearningItem | null>(null);

  const [skillName, setSkillName] = useState('');
  const [level, setLevel] = useState(1);
  const [progress, setProgress] = useState(0);
  const [startDate, setStartDate] = useState(todayIso());
  const [status, setStatus] = useState<'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'>('IN_PROGRESS');
  const [goal, setGoal] = useState('');
  const [description, setDescription] = useState('');

  const learningQuery = useQuery({
    queryKey: ['employee-my-learning'],
    queryFn: () => apiFetch<MyLearningResponse>('/learning/my'),
  });

  const resetForm = () => {
    setEditing(null);
    setSkillName('');
    setLevel(1);
    setProgress(0);
    setStartDate(todayIso());
    setStatus('IN_PROGRESS');
    setGoal('');
    setDescription('');
  };

  const openAdd = (prefillSkill?: string) => {
    resetForm();
    if (prefillSkill) setSkillName(prefillSkill);
    setModalOpen(true);
  };

  const openEdit = (item: EmployeeLearningItem) => {
    setEditing(item);
    setSkillName(item.skillName);
    setLevel(item.level);
    setProgress(item.progress);
    setStartDate(item.startDate.slice(0, 10));
    setStatus(item.status);
    setGoal(item.goal ?? '');
    setDescription(item.description ?? '');
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        skillName: skillName.trim(),
        level: Number(level),
        progress: status === 'COMPLETED' ? 100 : Number(progress),
        startDate,
        status,
        goal: goal.trim() || null,
        description: description.trim() || null,
      };
      if (editing) {
        return apiFetch(`/learning/my/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/learning/my', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success(editing ? 'Learning skill updated' : 'Learning skill added');
      setModalOpen(false);
      resetForm();
      void queryClient.invalidateQueries({ queryKey: ['employee-my-learning'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-learning-dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to save learning skill');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/learning/my/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Learning record removed');
      void queryClient.invalidateQueries({ queryKey: ['employee-my-learning'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-learning-dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Failed to remove record');
    },
  });

  const summary = learningQuery.data?.summary ?? {
    totalSkills: 0,
    completed: 0,
    inProgress: 0,
    notStarted: 0,
    avgProgress: 0,
  };
  const items = learningQuery.data?.items ?? [];

  return (
    <div className="space-y-4">
      {/* Header */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-[#2563EB]" />
            My Learning &amp; Skills
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Track the technologies you are learning, your current level (1–5), and progress. Changes
            sync automatically to the Admin Learning Center.
          </p>
        </div>
        <Button onClick={() => openAdd()}>
          <Plus className="h-4 w-4" /> Add Skill
        </Button>
      </Card>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Total Skills</div>
          <div className="mt-1 text-2xl font-extrabold text-[var(--text-primary)] tabular-nums">
            {summary.totalSkills}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">In Progress</div>
          <div className="mt-1 text-2xl font-extrabold text-cyan-500 tabular-nums">
            {summary.inProgress}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Completed</div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-500 tabular-nums">
            {summary.completed}
          </div>
        </Card>
        <Card className="p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Avg Progress</div>
          <div className="mt-1 text-2xl font-extrabold text-[#2563EB] tabular-nums">
            {summary.avgProgress}%
          </div>
        </Card>
      </div>

      {/* Quick add chips */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-[11px] text-[var(--text-muted)] mr-1">Quick add:</span>
        {QUICK_SKILLS.map((sk) => (
          <button
            key={sk}
            type="button"
            onClick={() => openAdd(sk)}
            className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[#2563EB] hover:text-[#2563EB] cursor-pointer transition-colors"
          >
            + {sk}
          </button>
        ))}
      </div>

      {/* Skills grid */}
      {items.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            title="No learning skills added yet"
            description="Click 'Add Skill' or pick a quick technology above (e.g., Java Level 2, Python Level 1)."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {items.map((item) => (
            <Card key={item.id} className="p-4 flex flex-col gap-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                    {item.skillName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone="cyan">Level {item.level}</Badge>
                    <Badge tone={statusTone(item.status)}>
                      {item.status === 'COMPLETED' && <CheckCircle2 className="h-3 w-3 mr-1" />}
                      {item.status === 'IN_PROGRESS' && <Clock className="h-3 w-3 mr-1" />}
                      {statusLabel(item.status)}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Edit"
                    onClick={() => openEdit(item)}
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Remove"
                    onClick={() => deleteMutation.mutate(item.id)}
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Progress bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--text-muted)]">Progress</span>
                  <span className="font-bold text-[var(--text-primary)] tabular-nums">
                    {item.progress}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--bg-canvas)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      item.status === 'COMPLETED' ? 'bg-emerald-500' : 'bg-[#2563EB]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }}
                  />
                </div>
              </div>

              {item.goal && (
                <div className="flex items-start gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <BookOpen className="h-3.5 w-3.5 text-[#2563EB] shrink-0 mt-0.5" />
                  <span className="line-clamp-2">
                    <strong>Goal:</strong> {item.goal}
                  </span>
                </div>
              )}

              {item.description && (
                <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                  {item.description}
                </p>
              )}

              <div className="mt-auto pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span>Started {formatDate(item.startDate)}</span>
                <span>Updated {formatDate(item.updatedAt)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.skillName}` : 'Add Learning Skill'}
        description="Record your technology, current level (1–5), and progress."
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Technology / Skill Name *
            </label>
            <Input
              value={skillName}
              onChange={(e) => setSkillName(e.target.value)}
              placeholder="e.g., Java, Python, React, Node.js"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                Level (1–5)
              </label>
              <SelectInput value={String(level)} onChange={(e) => setLevel(Number(e.target.value))}>
                <option value="1">Level 1 (Beginner)</option>
                <option value="2">Level 2 (Basic)</option>
                <option value="3">Level 3 (Intermediate)</option>
                <option value="4">Level 4 (Advanced)</option>
                <option value="5">Level 5 (Expert)</option>
              </SelectInput>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Status</label>
              <SelectInput
                value={status}
                onChange={(e) => {
                  const next = e.target.value as 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
                  setStatus(next);
                  if (next === 'COMPLETED') setProgress(100);
                }}
              >
                <option value="NOT_STARTED">Not Started</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="COMPLETED">Completed</option>
              </SelectInput>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
                Start Date
              </label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>Progress %</span>
              <span className="font-bold text-[var(--text-primary)] tabular-nums">
                {status === 'COMPLETED' ? 100 : progress}%
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              value={status === 'COMPLETED' ? 100 : progress}
              disabled={status === 'COMPLETED'}
              onChange={(e) => setProgress(Number(e.target.value))}
              className="w-full accent-[#2563EB]"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Learning Goal (optional)
            </label>
            <Input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="e.g., Build a Spring Boot REST API"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">
              Notes / Description (optional)
            </label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Courses, topics covered, or practice notes..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={saveMutation.isPending}
              disabled={skillName.trim().length < 1}
              onClick={() => saveMutation.mutate()}
            >
              {editing ? 'Save Changes' : 'Add Skill'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

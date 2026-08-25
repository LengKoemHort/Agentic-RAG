"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2, Check, X, Plus, MessageSquare } from "lucide-react";
import { useUser } from "@/context/UserContext";
import { isSuperAdmin } from "@/services/users/user-helper";
import { Button } from "@/components/ui/button";
import ConfirmDialog from "@/app/(main)/_document-management/(components)/confirm-delete";
import getDepartments, {
  createDepartment,
  updateDepartment,
  deleteDepartment,
} from "@/services/documents/department.service";
import getDocumentTypes, {
  createDocumentType,
  updateDocumentType,
  deleteDocumentType,
} from "@/services/documents/document-type.service";
import {
  getSystemHealth,
  getQueueStats,
  getFeedbackSummary,
} from "@/services/admin/dashboard.service";
import Link from "next/link";

interface NamedItem {
  id: string;
  name: string;
}

function AdminListPanel({
  title,
  items,
  isLoading,
  onCreate,
  onUpdate,
  onDelete,
  isMutating,
}: {
  title: string;
  items: NamedItem[];
  isLoading: boolean;
  onCreate: (name: string) => void;
  onUpdate: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  isMutating: boolean;
}) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<NamedItem | null>(null);

  const handleCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreate(trimmed);
    setNewName("");
  };

  const startEdit = (item: NamedItem) => {
    setEditingId(item.id);
    setEditingName(item.name);
  };

  const saveEdit = () => {
    const trimmed = editingName.trim();
    if (editingId && trimmed) {
      onUpdate(editingId, trimmed);
    }
    setEditingId(null);
  };

  return (
    <div className="bg-base-100 border border-base-300 rounded-lg p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold">{title}</h3>
        <span className="text-xs text-base-content/60">{items.length}</span>
      </div>

      <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
        {isLoading && <div className="text-xs text-base-content/60">Loading...</div>}
        {!isLoading && items.length === 0 && (
          <div className="text-xs text-base-content/60">None yet.</div>
        )}
        {items.map((item) => (
          <div
            key={item.id}
            className="flex items-center gap-2 border border-base-300 rounded-md px-3 py-2"
          >
            {editingId === item.id ? (
              <>
                <input
                  className="input input-bordered input-sm flex-1"
                  value={editingName}
                  onChange={(e) => setEditingName(e.target.value)}
                  autoFocus
                />
                <button className="p-1 text-green-600" onClick={saveEdit} title="Save">
                  <Check size={16} />
                </button>
                <button className="p-1 text-base-content/60" onClick={() => setEditingId(null)} title="Cancel">
                  <X size={16} />
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm">{item.name}</span>
                <button className="p-1 text-base-content/60 hover:text-base-content" onClick={() => startEdit(item)} title="Rename">
                  <Pencil size={14} />
                </button>
                <button className="p-1 text-red-500 hover:text-red-600" onClick={() => setDeleteTarget(item)} title="Delete">
                  <Trash2 size={14} />
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="flex gap-2 mt-1">
        <input
          className="input input-bordered input-sm flex-1"
          placeholder={`New ${title.toLowerCase()} name`}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleCreate()}
        />
        <Button size="sm" onClick={handleCreate} disabled={isMutating || !newName.trim()}>
          <Plus size={14} />
          Add
        </Button>
      </div>

      <ConfirmDialog
        isOpen={!!deleteTarget}
        title={`Delete ${title.slice(0, -1)}`}
        message={`Are you sure you want to delete "${deleteTarget?.name}"?`}
        warning="This can't be undone."
        btnLabel="Delete"
        cls="btn bg-red-500 hover:bg-red-600 text-white"
        onClose={() => setDeleteTarget(null)}
        onDelete={() => {
          if (deleteTarget) onDelete(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}

export default function AdminDashboardPage() {
  const { user, loading } = useUser();
  const queryClient = useQueryClient();
  const canAccess = isSuperAdmin(user);

  const departmentsQuery = useQuery({
    queryKey: ["departments"],
    queryFn: getDepartments,
    enabled: canAccess,
  });
  const docTypesQuery = useQuery({
    queryKey: ["documentTypes"],
    queryFn: getDocumentTypes,
    enabled: canAccess,
  });
  const healthQuery = useQuery({
    queryKey: ["admin", "system-health"],
    queryFn: getSystemHealth,
    enabled: canAccess,
    refetchInterval: 30_000,
  });
  const queueQuery = useQuery({
    queryKey: ["admin", "queue-stats"],
    queryFn: getQueueStats,
    enabled: canAccess,
    refetchInterval: 15_000,
  });
  const feedbackQuery = useQuery({
    queryKey: ["admin", "feedback-summary"],
    queryFn: getFeedbackSummary,
    enabled: canAccess,
  });

  const deptMutations = {
    create: useMutation({
      mutationFn: (name: string) => createDepartment(name),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
      onError: () => alert("Could not create department, please try again."),
    }),
    update: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) => updateDepartment(id, name),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
      onError: () => alert("Could not update department, please try again."),
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteDepartment(id),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["departments"] }),
      onError: (error: any) =>
        alert(error?.response?.data?.result_message || "Could not delete department, please try again."),
    }),
  };

  const docTypeMutations = {
    create: useMutation({
      mutationFn: (name: string) => createDocumentType(name),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documentTypes"] }),
      onError: () => alert("Could not create document type, please try again."),
    }),
    update: useMutation({
      mutationFn: ({ id, name }: { id: string; name: string }) => updateDocumentType(id, name),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documentTypes"] }),
      onError: () => alert("Could not update document type, please try again."),
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteDocumentType(id),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documentTypes"] }),
      onError: (error: any) =>
        alert(error?.response?.data?.result_message || "Could not delete document type, please try again."),
    }),
  };

  if (loading) return null;

  if (!canAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <h1 className="text-6xl font-bold text-gray-900 mb-4">404</h1>
          <p className="text-xl text-gray-600 mb-2">That&apos;s an error.</p>
          <p className="text-gray-500">
            You don&apos;t have the permission to access that web page.
          </p>
        </div>
      </div>
    );
  }

  const health = healthQuery.data ?? [];
  const queue = queueQuery.data;
  const feedback = feedbackQuery.data;

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Admin Dashboard</h2>
        <p className="text-sm text-base-content/60 mt-1">
          System status, and department / document-type management.
        </p>
      </div>

      {/* System health strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {health.map((item) => (
          <div key={item.name} className="bg-base-100 border border-base-300 rounded-lg p-3 flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${item.ok ? "bg-green-500" : "bg-amber-500"}`} />
            <div>
              <div className="text-xs text-base-content/60">{item.name}</div>
              <div className="text-sm font-semibold">{item.ok ? "Healthy" : item.detail}</div>
            </div>
          </div>
        ))}
        <div className="bg-base-100 border border-base-300 rounded-lg p-3 flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${queue && queue.activeTasks + queue.reservedTasks + queue.scheduledTasks === 0 ? "bg-green-500" : "bg-amber-500"}`} />
          <div>
            <div className="text-xs text-base-content/60">RAG queue</div>
            <div className="text-sm font-semibold">
              {queue ? `${queue.activeTasks + queue.reservedTasks + queue.scheduledTasks} pending` : "..."}
            </div>
          </div>
        </div>
      </div>

      {/* Departments / Document Types */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <AdminListPanel
          title="Departments"
          items={departmentsQuery.data ?? []}
          isLoading={departmentsQuery.isLoading}
          isMutating={deptMutations.create.isPending || deptMutations.update.isPending || deptMutations.remove.isPending}
          onCreate={(name) => deptMutations.create.mutate(name)}
          onUpdate={(id, name) => deptMutations.update.mutate({ id, name })}
          onDelete={(id) => deptMutations.remove.mutate(id)}
        />
        <AdminListPanel
          title="Document Types"
          items={docTypesQuery.data ?? []}
          isLoading={docTypesQuery.isLoading}
          isMutating={docTypeMutations.create.isPending || docTypeMutations.update.isPending || docTypeMutations.remove.isPending}
          onCreate={(name) => docTypeMutations.create.mutate(name)}
          onUpdate={(id, name) => docTypeMutations.update.mutate({ id, name })}
          onDelete={(id) => docTypeMutations.remove.mutate(id)}
        />
      </div>

      {/* Feedback snapshot */}
      <div className="bg-base-100 border border-base-300 rounded-lg p-4 flex items-center gap-8">
        <div>
          <div className="text-lg font-bold">{feedback?.total ?? "..."}</div>
          <div className="text-xs text-base-content/60">Total feedback</div>
        </div>
        <div>
          <div className="text-lg font-bold">{feedback?.positive ?? "..."}</div>
          <div className="text-xs text-base-content/60">Positive</div>
        </div>
        <div>
          <div className="text-lg font-bold">{feedback?.negative ?? "..."}</div>
          <div className="text-xs text-base-content/60">Negative</div>
        </div>
        <Link href="/feedback" className="ml-auto text-sm font-semibold text-primary hover:underline flex items-center gap-1">
          <MessageSquare size={14} />
          View all feedback
        </Link>
      </div>
    </div>
  );
}

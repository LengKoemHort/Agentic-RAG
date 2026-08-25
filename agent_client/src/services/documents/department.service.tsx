import API from "@/lib/axios";
import { logger } from "@/lib/logger";

type DepartmentOption = {
  id: string;
  name: string;
};

const LEADING_NUMBER_PATTERN = /^(\d+)\s*\./;

function getLeadingDepartmentNumber(name: string): number | null {
  const match = name.match(LEADING_NUMBER_PATTERN);
  if (!match) {
    return null;
  }

  const parsed = Number.parseInt(match[1], 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function sortDepartmentsAscending(
  departments: DepartmentOption[]
): DepartmentOption[] {
  return [...departments].sort((left, right) => {
    const leftNumber = getLeadingDepartmentNumber(left.name);
    const rightNumber = getLeadingDepartmentNumber(right.name);

    if (leftNumber !== null && rightNumber !== null && leftNumber !== rightNumber) {
      return leftNumber - rightNumber;
    }

    if (leftNumber !== null && rightNumber === null) {
      return -1;
    }

    if (leftNumber === null && rightNumber !== null) {
      return 1;
    }

    return left.name.localeCompare(right.name, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });
}

export default async function getDepartments() {
  try {
    const res = await API.get("/api/departments/");
    const departments = Array.isArray(res.data?.body)
      ? (res.data.body as DepartmentOption[])
      : [];

    return sortDepartmentsAscending(departments);
  } catch (error) {
    logger.error('departments', "Error fetching departments:", error);
    return [];
  }
}

export async function createDepartment(name: string) {
  try {
    const res = await API.post("/api/departments/create/", { name });
    return res.data.body;
  } catch (error) {
    logger.error('departments', "Error creating department:", error);
    throw error;
  }
}

export async function updateDepartment(id: string, name: string) {
  try {
    const res = await API.put(`/api/departments/${id}/update/`, { name });
    return res.data.body;
  } catch (error) {
    logger.error('departments', "Error updating department:", error);
    throw error;
  }
}

export async function deleteDepartment(id: string) {
  try {
    await API.delete(`/api/departments/${id}/delete/`);
  } catch (error) {
    logger.error('departments', "Error deleting department:", error);
    throw error;
  }
}

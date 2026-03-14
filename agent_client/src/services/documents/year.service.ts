import API from "@/lib/axios";

export default async function getYears() {
  try {
    const res = await API.get("/api/documents/years/");
    return res.data.body;
  } catch (error) {
    console.error("Error fetching years:", error);
    return [];
  }
}
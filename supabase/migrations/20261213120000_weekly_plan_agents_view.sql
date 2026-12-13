-- 업무 카드 '담당 에이전트': notion.weekly_plan."담당에이전트"(text[])는 따로 추가돼 있음.
-- 앱은 public.weekly_plan 뷰로 읽고 쓰므로, 뷰 끝에 그 칸을 붙인다. (기존 칸 순서는 그대로)
create or replace view public.weekly_plan with (security_invoker = true) as
select notion_page_id, notion_url, created_time, last_edited_time, client, "순서", client_editors,
  due_start, due_end, due_is_datetime, status, "담당자", brand, "상세", "영역", week, "세부", task,
  "메모", "브랜드", "날짜_start", "날짜_end", "날짜_is_datetime", "완료", "로컬id", "유형",
  body_markdown, properties, synced_at, files_storage, body_checked_at, deleted_at,
  "담당에이전트"
from notion.weekly_plan;

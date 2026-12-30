-- 스레드 글 화면 레퍼런스: 원문 사진·영상 여러 장을 넘겨 보기 위해 threads_week_board의 revisions[].ref에
-- capture_url, capture_urls(structure.capture_urls 배열), media_count(structure.media_count)를 더한다.
-- 표 구조는 그대로. 함수 본문의 ref 객체에서 'image_path' 다음에 세 키만 덧붙임 (적용은 아래 DO 블록 그대로).
do $mig$
declare d text; old text := '''image_path'', r.image_path,
          ''likes'''; neu text := '''image_path'', r.image_path, ''capture_url'', r.capture_url,
          ''capture_urls'', case when jsonb_typeof(r.structure->''capture_urls'') = ''array'' then r.structure->''capture_urls'' else null end,
          ''media_count'', case when jsonb_typeof(r.structure->''media_count'') = ''number'' then r.structure->''media_count'' else null end,
          ''likes''';
begin
  d := pg_get_functiondef('public.threads_week_board(date)'::regprocedure);
  if (length(d) - length(replace(d, old, ''))) / length(old) <> 1 then raise exception 'snippet not unique'; end if;
  execute replace(d, old, neu);
end $mig$;

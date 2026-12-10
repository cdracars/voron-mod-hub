# Preserve printer listing scope in filters and shared links

Voron Mod Hub preserves the printer family or revision named by the upstream catalog. A family filter includes its revisions. A revision filter shows explicit matches first, followed by family-level listings under **Revision unspecified**. The selected sort applies within each group.

Existing shared links keep the scope of their printer keys. Exact revisions use distinct keys so older links continue to represent the selections people shared.

The first release matches all selected printers. A fast follow adds a choice between **All selected printers** and **Any selected printer** so people can browse across several machines.

Show the mode control when at least two printers are selected. Shared links encode **Any** when active and default to **All** otherwise. In **All**, a result belongs under **Revision unspecified** if any selected revision relies on a family-level listing. In **Any**, an explicit match to at least one selection belongs in the main results. Display the actual upstream printer labels in both modes.

Recognized printer names in search can suggest a printer filter. Accepting the suggestion moves the recognized printer text into a removable filter chip and leaves the remaining words in the search box. For example, accepting V2.4r2 in a search for V2.4r2 fan leaves fan in the search box.

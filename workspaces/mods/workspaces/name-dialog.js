// Names a sidebar folder: a new one (holding `space`, if given) or `folder`'s new name.
// Styled after Herdr's prompt, which can only hand the name to an app command.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { closeOverlay, props, setShared, shared } from "herdr";
import { FOLDERS, addFolder, renameFolder } from "./groups.js";

export class NameDialog {
  constructor(options, cx) {
    this.options = options;
    const value = (shared(FOLDERS) ?? []).find(f => f.id === options.folder)?.name ?? "";
    this.input = InputState.new({ value });
    if (value) this.input.set_selected_range({ start: 0, end: value.length });
    this.input.on("submit", () => this.save());
    this.input.focus();
    // Again once the menu it was opened from has closed and given the keyboard back.
    cx.timer.after(600, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  save() {
    const name = this.input.value().trim();
    if (!name) return;
    const { folder, space } = this.options;
    const folders = shared(FOLDERS) ?? [];
    setShared(FOLDERS, folder ? renameFolder(folders, folder, name) : addFolder(folders, name, space));
    closeOverlay(props().overlay);
  }

  render(t) {
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click(action).child(text);
    return v_flex().id("folder-name").track_focus(this.handle).w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .child(div().text_size(15).font_semibold().child(this.options.folder ? "Rename folder" : "New folder"))
      .child(div().pt(16).pb(7).text_size(11.5).text_color(t.muted).child("Name"))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent).bg(t.background).text_size(12.8).text_color(t.foreground))
      .child(div().pt(6).text_size(11.5).text_color(t.muted).child("Only groups workspaces in this sidebar."))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("folder-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("folder-save", "Save", true, () => this.save())));
  }
}

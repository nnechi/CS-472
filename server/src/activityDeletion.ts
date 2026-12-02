import { Router } from "express";
import { isObjectIdOrHexString } from "mongoose";
import { requireLogin } from "./auth/requireLogin";
import { Activity } from "./models/Activity";
import { deleteActivityNote } from "./notes";
import { closeRoomsForActivity, type AppServer } from "./socket";

export function activityDeletionRouter(io: AppServer): Router {
  const router = Router();
  router.delete("/api/activities/:activityId", requireLogin, async (req, res) => {
    const activityId = req.params.activityId.trim();
    const teacherId = req.session.user!.id;
    if (!isObjectIdOrHexString(activityId)) {
      res.status(400).json({ error: "Invalid activity id." });
      return;
    }
    try {
      const deleted = await Activity.findOneAndDelete({ _id: activityId, teacherId });
      if (!deleted) {
        res.status(404).json({ error: "Cannot find that activity." });
        return;
      }
      await closeRoomsForActivity(io, activityId, teacherId);
      await deleteActivityNote(activityId, teacherId);
      res.status(200).json({ message: "Deleted activity." });
    } catch (error) {
      console.error(error);
      res.status(500).json({ error: "Failed to delete the activity." });
    }
  });
  return router;
}
